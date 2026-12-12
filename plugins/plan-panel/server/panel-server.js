'use strict';

// Serves the Plan Panel over HTTP on loopback.
//
// The panel is opened as a Codex browser tab pointed at this server, so the
// renderer runs inside the ChatGPT process tree instead of a separate
// Electron application.

const fs = require('fs');
const http = require('http');
const path = require('path');

const store = require('./plan-store');
const { buildDisplayPlan } = require('./plan-summarize');
const { writePlanDocument, planFilePath } = require('./plan-document-writer');
const { resolveThreadCwd } = require('./thread-workspace');
const codexTabs = require('./codex-tabs');

const PANEL_DIR = path.join(__dirname, '..', 'panel');

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function readPanelData() {
  const state = store.readState();
  const threadIds = Object.keys(state.threads);

  if (!threadIds.length) {
    return { threadId: null, plan: null, counts: null, display: null, hiddenCompleted: 0, hiddenPending: 0 };
  }

  const threadId = threadIds.sort((a, b) => {
    const left = state.threads[a].updatedAt || '';
    const right = state.threads[b].updatedAt || '';
    return right.localeCompare(left);
  })[0];

  const entry = state.threads[threadId];
  const display = buildDisplayPlan(entry.plan);
  return {
    threadId,
    plan: entry.plan,
    explanation: entry.explanation,
    updatedAt: entry.updatedAt,
    counts: store.summarize(entry),
    display: display.steps,
    hiddenCompleted: display.hiddenCompleted,
    hiddenPending: display.hiddenPending
  };
}

function sendJson(res, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendFile(res, file) {
  fs.readFile(file, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const type = CONTENT_TYPES[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (url.pathname === '/api/state') {
      sendJson(res, readPanelData());
      return;
    }

    // Opens the complete plan as a rendered document in the Codex
    // display-tabs sidebar.
    if (url.pathname === '/api/open-full-plan' && req.method === 'POST') {
      const data = readPanelData();
      if (!data.threadId) {
        sendJson(res, { ok: false, error: 'No plan is published.' });
        return;
      }

      const entry = store.getPlan(data.threadId);
      const cwd = resolveThreadCwd(data.threadId);
      const documentPath = entry ? writePlanDocument(entry, cwd ? { cwd } : {}) : planFilePath({});

      codexTabs
        .openFileInCodex(documentPath, data.threadId)
        .then(() => sendJson(res, { ok: true, documentPath, opened: true }))
        .catch((error) => sendJson(res, { ok: false, error: error.message, documentPath }));
      return;
    }

    // The plan document path, so the panel can link to it. The Codex file
    // manager renders the Markdown as a document rather than as source.
    if (url.pathname === '/api/plan-document') {
      const data = readPanelData();
      if (!data.threadId) {
        sendJson(res, { ok: false, error: 'No plan is published.' });
        return;
      }

      const entry = store.getPlan(data.threadId);
      const cwd = resolveThreadCwd(data.threadId);
      const documentPath = entry ? writePlanDocument(entry, cwd ? { cwd } : {}) : planFilePath({});
      sendJson(res, { ok: true, documentPath });
      return;
    }

    // The panel entry point.
    if (url.pathname === '/' || url.pathname === '/panel' || url.pathname === '/panel/') {
      sendFile(res, path.join(PANEL_DIR, 'index.html'));
      return;
    }

    // Static assets, restricted to the panel directory.
    const requested = path.join(PANEL_DIR, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!requested.startsWith(PANEL_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    sendFile(res, requested);
  });
}

let server = null;
let port = null;

// Starts the panel server if it is not already running. Returns the port.
function ensurePanelServer() {
  if (server && port) return port;

  server = createServer();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      resolve(port);
    });
  });
}

function panelUrl() {
  return port ? `http://127.0.0.1:${port}/panel` : null;
}

function closePanelServer() {
  if (server) {
    server.close();
    server = null;
    port = null;
  }
}

module.exports = { ensurePanelServer, panelUrl, closePanelServer, readPanelData, createServer };
