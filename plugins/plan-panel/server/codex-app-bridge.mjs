'use strict';

// Bridges a single framed request to the Codex desktop app's native pipe.
//
// The Codex app exposes its `open_in_codex` tool over a named pipe on
// Windows. Node cannot open that pipe directly, so the request is relayed
// through the app's own app-tools helper launcher, which performs the
// native-pipe handshake and forwards framed JSON-RPC.

import net from 'node:net';

const PIPE_ENV = 'CODEX_APP_TOOLS_PIPE_PATH';
const TOKEN_ENV = 'CODEX_APP_TOOLS_TOKEN';
const MAX_FRAME_BYTES = 8 * 1024 * 1024;

const pipePath = process.env[PIPE_ENV];
const token = process.env[TOKEN_ENV] || '';

function encodeFrame(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const frame = Buffer.allocUnsafe(body.length + 4);
  frame.writeUInt32LE(body.length, 0);
  body.copy(frame, 4);
  return frame;
}

function send(message) {
  process.stdout.write(encodeFrame(message));
}

function fail(message) {
  send({ id: 1, error: { code: -32000, message } });
  process.exit(0);
}

if (!pipePath) {
  fail(`Missing ${PIPE_ENV}; the Codex app did not expose the panel bridge.`);
}

const socket = net.createConnection(pipePath);
let buffer = Buffer.alloc(0);
let requestSent = false;

socket.on('error', (error) => fail(`Could not reach the Codex app pipe: ${error.message}`));

socket.on('connect', () => {
  process.stdin.once('data', (chunk) => {
    if (requestSent) return;
    requestSent = true;

    // The request frame arrives already framed by the caller; forward it with
    // the token the Codex app expects.
    const length = chunk.readUInt32LE(0);
    const body = JSON.parse(chunk.slice(4, 4 + length).toString('utf8'));
    socket.write(encodeFrame({ ...body, token }));
  });

  process.stdin.on('end', () => socket.end());
});

socket.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);

  for (;;) {
    if (buffer.length < 4) return;
    const length = buffer.readUInt32LE(0);
    if (length > MAX_FRAME_BYTES) {
      fail('Codex app returned an oversized frame.');
      return;
    }
    if (buffer.length < 4 + length) return;

    const body = buffer.slice(4, 4 + length).toString('utf8');
    buffer = buffer.slice(4 + length);

    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      fail('Codex app returned an invalid frame.');
      return;
    }

    send(parsed);
    socket.end();
    process.exit(0);
  }
});

socket.on('close', () => {
  if (!requestSent) fail('The Codex app closed the pipe before the request was sent.');
});
