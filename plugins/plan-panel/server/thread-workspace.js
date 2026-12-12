'use strict';

// Resolves the working directory of a Codex thread.
//
// The MCP call metadata carries the thread id but not the working directory,
// so the thread's cwd is read from the Codex thread database. Falls back to
// the process cwd when the thread cannot be found.

const fs = require('fs');
const os = require('os');
const path = require('path');

function codexHome() {
  const override = process.env.CODEX_HOME;
  if (override && override.trim()) return override.trim();
  return path.join(os.homedir(), '.codex');
}

function threadDatabasePath() {
  return path.join(codexHome(), 'state_5.sqlite');
}

// The thread id is also embedded in the rollout file name, which gives a
// dependency-free way to find the workspace when the database is locked.
function cwdFromRollouts(threadId) {
  const sessionsRoot = path.join(codexHome(), 'sessions');
  if (!threadId || !fs.existsSync(sessionsRoot)) return null;

  const candidates = [];

  // Check the most recent days first; a thread is almost always current.
  // Session files live at sessions/<year>/<month>/<day>/rollout-*.jsonl.
  for (let back = 0; back < 14; back += 1) {
    const day = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
    candidates.push(path.join(sessionsRoot, day.slice(0, 4), day.slice(5, 7), day.slice(8, 10)));
  }

  for (const dir of candidates) {
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.includes(threadId) || !entry.endsWith('.jsonl')) continue;
      const file = path.join(dir, entry);
      try {
        const fd = fs.openSync(file, 'r');
        const buffer = Buffer.alloc(65536);
        const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
        fs.closeSync(fd);
        const head = buffer.slice(0, read).toString('utf8');
        const match = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(head);
        if (match) {
          try {
            return JSON.parse(`"${match[1]}"`);
          } catch {
            // Fall through to the next candidate.
          }
        }
      } catch {
        // Try the next candidate.
      }
    }
  }

  return null;
}

function cwdFromDatabase(threadId) {
  const dbPath = threadDatabasePath();
  if (!fs.existsSync(dbPath)) return null;

  try {
    const { execFileSync } = require('child_process');
    const script = `
import sqlite3
conn = sqlite3.connect(${JSON.stringify(dbPath)})
row = conn.execute('SELECT cwd FROM threads WHERE id = ?', (${JSON.stringify(threadId)},)).fetchone()
print(row[0] if row and row[0] else '')
`;
    const out = execFileSync('python', ['-c', script], { encoding: 'utf8', timeout: 5000 }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function resolveThreadCwd(threadId) {
  if (!threadId) return null;
  return cwdFromRollouts(threadId) || cwdFromDatabase(threadId) || null;
}

module.exports = { resolveThreadCwd, codexHome, threadDatabasePath, cwdFromRollouts, cwdFromDatabase };
