'use strict';

// Writes the plan to a Markdown file inside the thread's workspace so the
// Codex app can open it in a display tab as a rendered document.

const fs = require('fs');
const os = require('os');
const path = require('path');

const { renderPlan } = require('./plan-document');

const PLAN_FILE_NAME = 'PLAN.md';

// The workspace root is taken from the thread metadata when available. The
// fallback keeps the file next to the other plugin state so the feature still
// works when the thread has no workspace.
function planDirectory(meta) {
  const cwd = meta && typeof meta.cwd === 'string' ? meta.cwd.trim() : '';
  if (cwd) return cwd;
  return path.join(os.homedir(), '.codex-plan-panel', 'workspace');
}

function planFilePath(meta) {
  return path.join(planDirectory(meta), PLAN_FILE_NAME);
}

function writePlanDocument(entry, meta) {
  const file = planFilePath(meta);
  const dir = path.dirname(file);

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, renderPlan(entry), 'utf8');

  return file;
}

module.exports = { writePlanDocument, planFilePath, planDirectory, PLAN_FILE_NAME };
