'use strict';

// Opens content in the Codex desktop app's display-tabs sidebar.
//
// The app exposes an `open_in_codex` tool that maps onto the
// `windows.tabs.open` action. The tool is served by the Codex app host and is
// reached over the same native pipe the bundled `codex-app-tools` plugin uses.

const fs = require('fs');
const os = require('os');
const path = require('path');

const PIPE_ENV = 'CODEX_APP_TOOLS_PIPE_PATH';
const TOKEN_ENV = 'CODEX_APP_TOOLS_TOKEN';

const MAX_FRAME_BYTES = 8 * 1024 * 1024;

function appToolsPipePath() {
  const value = process.env[PIPE_ENV];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function appToolsToken() {
  const value = process.env[TOKEN_ENV];
  return typeof value === 'string' ? value : '';
}

// The pipe lives in a platform specific directory. On Windows the Codex app
// uses a named pipe, which Node cannot open directly, so the bundled helper
// launcher is used to bridge it when the path is not a socket file.
function helperLauncher() {
  const override = process.env.CODEX_APP_TOOLS_LAUNCHER;
  if (override && fs.existsSync(override)) return override;

  const resources = process.env.CODEX_ELECTRON_RESOURCES_PATH;
  if (!resources) return null;

  const candidate = path.join(
    resources,
    'plugins',
    'openai-bundled',
    'plugins',
    'codex-app-tools',
    'scripts',
    'launch_codex_app_tools_mcp.cmd'
  );
  return fs.existsSync(candidate) ? candidate : null;
}

function encodeFrame(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const frame = Buffer.allocUnsafe(body.length + 4);
  frame.writeUInt32LE(body.length, 0);
  body.copy(frame, 4);
  return frame;
}

function decodeFrames(buffer) {
  const messages = [];
  let offset = 0;

  while (buffer.length - offset >= 4) {
    const length = buffer.readUInt32LE(offset);
    if (length > MAX_FRAME_BYTES) throw new Error('Frame too large');
    if (buffer.length - offset - 4 < length) break;
    const body = buffer.slice(offset + 4, offset + 4 + length).toString('utf8');
    offset += 4 + length;
    try {
      messages.push(JSON.parse(body));
    } catch {
      // Ignore malformed frames.
    }
  }

  return { messages, rest: buffer.slice(offset) };
}

// Sends a single request over the app-tools pipe and resolves with the reply.
function requestHost(method, params, timeoutMs = 10000) {
  const pipePath = appToolsPipePath();
  if (!pipePath) {
    return Promise.reject(new Error(`Missing ${PIPE_ENV}; the Codex app did not expose the panel bridge.`));
  }

  const launcher = helperLauncher();

  return new Promise((resolve, reject) => {
    let child;

    const spawnArgs = launcher
      ? ['/d', '/s', '/c', 'call', launcher, path.join(__dirname, 'codex-app-bridge.mjs')]
      : null;

    if (spawnArgs) {
      child = require('child_process').spawn('cmd.exe', spawnArgs, {
        stdio: ['pipe', 'pipe', 'ignore'],
        env: process.env
      });
    } else {
      child = require('child_process').spawn('node', [path.join(__dirname, 'codex-app-bridge.mjs')], {
        stdio: ['pipe', 'pipe', 'ignore'],
        env: process.env
      });
    }

    let buffer = Buffer.alloc(0);
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error('Timed out waiting for the Codex app bridge.'));
    }, timeoutMs);

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });

    child.stdout.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = decodeFrames(buffer);
      } catch (error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.kill();
        reject(error);
        return;
      }
      buffer = decoded.rest;

      for (const message of decoded.messages) {
        if (settled) break;
        settled = true;
        clearTimeout(timer);
        child.kill();
        if (message.error) {
          reject(new Error(message.error.message || 'Codex app bridge error'));
          return;
        }
        resolve(message.result);
      }
    });

    child.stdin.write(
      encodeFrame({
        id: 1,
        jsonrpc: '2.0',
        token: appToolsToken(),
        method,
        params
      })
    );
  });
}

// Opens a file in the Codex display-tabs sidebar.
async function openFileInCodex(filePath, threadId) {
  const params = {
    target: { type: 'file', path: filePath },
    placement: 'right'
  };
  if (threadId) params.threadId = threadId;

  const result = await requestHost('tools/call', {
    arguments: params,
    callerSource: 'codex',
    callId: `plan-panel-${Date.now()}`,
    namespace: 'codex_app',
    threadId: threadId || undefined,
    tool: 'open_in_codex',
    turnId: undefined
  });

  return result;
}

// Opens a URL in a Codex browser tab.
async function openUrlInCodex(url, threadId) {
  const params = {
    target: { type: 'browser', url },
    placement: 'right'
  };
  if (threadId) params.threadId = threadId;

  return requestHost('tools/call', {
    arguments: params,
    callerSource: 'codex',
    callId: `plan-panel-${Date.now()}`,
    namespace: 'codex_app',
    threadId: threadId || undefined,
    tool: 'open_in_codex',
    turnId: undefined
  });
}

module.exports = {
  openFileInCodex,
  openUrlInCodex,
  requestHost,
  appToolsPipePath,
  appToolsToken,
  helperLauncher,
  encodeFrame,
  decodeFrames
};
