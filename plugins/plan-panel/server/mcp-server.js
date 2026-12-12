'use strict';

// MCP stdio server for the Plan Panel plugin.
//
// Exposes plan tracking tools so the agent can publish, update and clear the
// plan that the floating panel renders. Implemented directly against the JSON-RPC
// framing used by the MCP stdio transport so the plugin has no runtime
// dependencies.

const fs = require('fs');
const path = require('path');
const store = require('./plan-store');
const { buildDisplayPlan } = require('./plan-summarize');
const { ensurePanelServer, panelUrl } = require('./panel-server');
const { writePlanDocument, planFilePath } = require('./plan-document-writer');
const { resolveThreadCwd } = require('./thread-workspace');
const codexTabs = require('./codex-tabs');

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'plan-panel', version: '1.0.0' };

const TOOLS = [
  {
    name: 'plan_set',
    description:
      'Publish a plan for the user in the floating Plan Panel. Call this once when the task is multi-step, before starting work. Each step is a short action phrase; keep steps focused on work, not on narration.',
    inputSchema: {
      type: 'object',
      properties: {
        plan: {
          type: 'array',
          description: 'The ordered plan steps.',
          items: {
            type: 'object',
            properties: {
              step: { type: 'string', description: 'Short description of the step.' },
              status: {
                type: 'string',
                enum: ['pending', 'inProgress', 'completed'],
                description: 'Step status. Defaults to pending.'
              }
            },
            required: ['step']
          }
        },
        explanation: {
          type: 'string',
          description: 'Optional one-line note about why this plan, shown under the plan title.'
        }
      },
      required: ['plan']
    }
  },
  {
    name: 'plan_update',
    description:
      'Update the status of one or more existing plan steps in the Plan Panel. Call this as soon as a step is finished so it is struck through, and when you start the next step.',
    inputSchema: {
      type: 'object',
      properties: {
        updates: {
          type: 'array',
          description: 'Step status changes. Match the step text to an existing step.',
          items: {
            type: 'object',
            properties: {
              step: { type: 'string', description: 'Exact text of the step to update.' },
              status: {
                type: 'string',
                enum: ['pending', 'inProgress', 'completed']
              }
            },
            required: ['step', 'status']
          }
        },
        explanation: {
          type: 'string',
          description: 'Optional one-line note shown under the plan title.'
        }
      },
      required: ['updates']
    }
  },
  {
    name: 'plan_clear',
    description: 'Remove the plan from the Plan Panel. Use when the task is done and no plan should remain visible.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'plan_get',
    description: 'Read the plan currently shown in the Plan Panel, including each step status.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'panel_open',
    description:
      'Open the Plan Panel in a Codex tab if it is not already visible. Use this only when the user asks to see the panel; the panel opens automatically when a plan is published.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'plan_open_full',
    description:
      'Open the complete plan as a document in the Codex display-tabs sidebar. Call this when the user asks to see the full plan; the panel button does this too.',
    inputSchema: { type: 'object', properties: {} }
  }
];

function resolveThreadId(args, meta) {
  const fromMeta = meta && (meta['openai/threadId'] || meta.threadId || meta.thread_id);
  if (typeof fromMeta === 'string' && fromMeta.trim()) return fromMeta.trim();
  const explicit = args && (args.threadId || args.thread_id);
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  return 'default';
}

function textResult(value) {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
  };
}

async function handleTool(name, args, meta) {
  const threadId = resolveThreadId(args, meta);

  // Keeps the plan document in the thread's workspace so the Codex app can
  // open it as a rendered document in the display-tabs sidebar.
  function syncPlanDocument(entry) {
    try {
      const cwd = resolveThreadCwd(threadId);
      return writePlanDocument(entry, cwd ? { cwd } : {});
    } catch (error) {
      process.stderr.write(`plan-panel: could not write the plan document: ${error.message}\n`);
      return null;
    }
  }

  // Opens the panel as a Codex browser tab so its renderer lives inside the
  // ChatGPT process tree.
  async function openPanelTab() {
    const port = await ensurePanelServer();
    const url = panelUrl();
    if (!port || !url) return { ok: false, error: 'The panel server did not start.' };
    try {
      await codexTabs.openUrlInCodex(url, threadId);
      return { ok: true, url };
    } catch (error) {
      return { ok: false, error: error.message, url };
    }
  }

  if (name === 'plan_set') {
    const entry = store.setPlan(threadId, args.plan, args.explanation);
    const documentPath = syncPlanDocument(entry);
    const port = await ensurePanelServer();
    const url = panelUrl();
    const panel = await openPanelTab();

    // When the app cannot open the tab itself the agent needs the URL so it
    // can point the user at the panel.
    const notes = [];
    if (!panel || !panel.ok) {
      notes.push(
        `The panel is served at ${url}. Open it in a Codex browser tab and tell the user the URL.`
      );
    }
    if (documentPath) {
      notes.push(`The full plan document is at ${documentPath}.`);
    }

    return textResult({
      ok: true,
      threadId,
      steps: entry.plan.length,
      documentPath,
      panelUrl: url,
      panelOpened: Boolean(panel && panel.ok),
      panelError: panel && panel.error ? panel.error : null,
      notes: notes.join(' '),
      plan: entry.plan
    });
  }

  if (name === 'plan_update') {
    const current = store.getPlan(threadId);
    if (!current) {
      return textResult({
        ok: false,
        error: 'No plan is published for this thread. Call plan_set first.',
        threadId
      });
    }

    const updates = Array.isArray(args.updates) ? args.updates : [];
    const byText = new Map(current.plan.map((item) => [item.step, item.status]));
    const matched = [];
    const unmatched = [];

    for (const update of updates) {
      if (!update || typeof update.step !== 'string') {
        unmatched.push(update);
        continue;
      }
      const key = update.step.trim();
      let status = update.status;
      if (status === 'in_progress' || status === 'in-progress') status = 'inProgress';
      if (!['pending', 'inProgress', 'completed'].includes(status)) {
        unmatched.push(update);
        continue;
      }
      if (byText.has(key)) {
        byText.set(key, status);
        matched.push(key);
      } else {
        unmatched.push(update.step);
      }
    }

    const nextPlan = current.plan.map((item) => ({ step: item.step, status: byText.get(item.step) }));
    const entry = store.setPlan(threadId, nextPlan, args.explanation !== undefined ? args.explanation : current.explanation);
    const documentPath = syncPlanDocument(entry);

    return textResult({
      ok: true,
      threadId,
      updated: matched.length,
      unmatched,
      documentPath,
      plan: entry.plan
    });
  }

  if (name === 'plan_clear') {
    const removed = store.clearPlan(threadId);
    return textResult({ ok: true, threadId, removed });
  }

  if (name === 'plan_get') {
    const entry = store.getPlan(threadId);
    if (!entry) return textResult({ ok: true, threadId, plan: null });
    return textResult({
      ok: true,
      threadId,
      plan: entry.plan,
      counts: store.summarize(entry),
      explanation: entry.explanation,
      updatedAt: entry.updatedAt
    });
  }

  if (name === 'panel_open') {
    const panel = await openPanelTab();
    return textResult(panel);
  }

  if (name === 'plan_open_full') {
    const entry = store.getPlan(threadId);
    if (!entry) {
      return textResult({ ok: false, error: 'No plan is published for this thread.', threadId });
    }

    const documentPath = syncPlanDocument(entry) || planFilePath({});
    try {
      await codexTabs.openFileInCodex(documentPath, threadId);
      return textResult({ ok: true, threadId, documentPath, opened: true });
    } catch (error) {
      return textResult({
        ok: false,
        error: error.message,
        documentPath,
        hint: 'Open the document from the panel link; the Codex file manager renders it in reading mode.'
      });
    }
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(message) {
  const body = JSON.stringify(message);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleMessage(message) {
  const { id, method, params } = message;

  if (method === 'initialize') {
    sendResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions:
        'Use plan_set before multi-step work, plan_update as steps complete, and plan_clear when the task is done. The Plan Panel shows this plan in a movable window and strikes through completed steps.'
    });
    return;
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;

  if (method === 'ping') {
    sendResult(id, {});
    return;
  }

  if (method === 'tools/list') {
    sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === 'tools/call') {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    const meta = (params && params._meta) || {};
    try {
      const result = await handleTool(name, args, meta);
      sendResult(id, result);
    } catch (error) {
      sendResult(id, {
        content: [{ type: 'text', text: `Plan panel error: ${error.message}` }],
        isError: true
      });
    }
    return;
  }

  if (id !== undefined) sendError(id, -32601, `Method not found: ${method}`);
}

function main() {
  let buffer = Buffer.alloc(0);

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    for (;;) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;

      const header = buffer.slice(0, headerEnd).toString('utf8');
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        buffer = buffer.slice(headerEnd + 4);
        continue;
      }

      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;

      const body = buffer.slice(start, start + length).toString('utf8');
      buffer = buffer.slice(start + length);

      try {
        handleMessage(JSON.parse(body)).catch((error) => {
          process.stderr.write(`plan-panel: ${error.stack || error.message}\n`);
        });
      } catch (error) {
        process.stderr.write(`plan-panel: ${error.stack || error.message}\n`);
      }
    }
  });

  process.stdin.on('end', () => process.exit(0));
}

if (require.main === module) main();

module.exports = { handleTool, handleMessage, TOOLS, resolveThreadId };
