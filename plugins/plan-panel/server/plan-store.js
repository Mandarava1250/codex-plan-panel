'use strict';

// Single source of truth for plan state shared between the MCP server and the
// Electron panel. The store is intentionally file-backed: the panel runs as a
// separate process, so state must survive across processes.

const fs = require('fs');
const os = require('os');
const path = require('path');

const VALID_STATUS = new Set(['pending', 'inProgress', 'completed']);

function stateDir() {
  const override = process.env.PLAN_PANEL_STATE_DIR;
  if (override) return override;
  return path.join(os.homedir(), '.codex-plan-panel');
}

function statePath() {
  return path.join(stateDir(), 'plan-state.json');
}

function emptyState() {
  return { threads: {} };
}

function readState() {
  try {
    const raw = fs.readFileSync(statePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.threads) return emptyState();
    return parsed;
  } catch {
    return emptyState();
  }
}

function writeState(state) {
  const dir = stateDir();
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `plan-state.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, statePath());
}

function normalizeStep(step) {
  const text = typeof step === 'string' ? step : step && step.step;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Each plan step needs a non-empty "step" string.');
  }
  const rawStatus = typeof step === 'object' && step ? step.status : 'pending';
  let status = rawStatus;
  if (status === 'in_progress' || status === 'in-progress') status = 'inProgress';
  if (!VALID_STATUS.has(status)) status = 'pending';
  return { step: text.trim(), status };
}

function normalizePlan(plan) {
  if (!Array.isArray(plan)) throw new Error('"plan" must be an array of steps.');
  return plan.map(normalizeStep);
}

// Applies a new plan for a thread. Steps are matched to the previous plan by
// text so that a partially updated plan keeps the completion state of steps the
// agent did not restate.
function setPlan(threadId, plan, explanation) {
  const state = readState();
  const previous = (state.threads[threadId] && state.threads[threadId].plan) || [];
  const previousByText = new Map(previous.map((item) => [item.step, item.status]));

  const normalized = normalizePlan(plan).map((item) => {
    const carried = previousByText.get(item.step);
    if (carried && item.status === 'pending') return { step: item.step, status: carried };
    return item;
  });

  state.threads[threadId] = {
    threadId,
    plan: normalized,
    explanation: typeof explanation === 'string' ? explanation : null,
    updatedAt: new Date().toISOString()
  };
  writeState(state);
  return state.threads[threadId];
}

function getPlan(threadId) {
  const state = readState();
  return state.threads[threadId] || null;
}

function clearPlan(threadId) {
  const state = readState();
  const existed = Boolean(state.threads[threadId]);
  delete state.threads[threadId];
  writeState(state);
  return existed;
}

function listThreads() {
  return Object.keys(readState().threads);
}

function summarize(entry) {
  if (!entry) return { total: 0, completed: 0, inProgress: 0, pending: 0 };
  const counts = { total: entry.plan.length, completed: 0, inProgress: 0, pending: 0 };
  for (const item of entry.plan) {
    if (item.status === 'completed') counts.completed += 1;
    else if (item.status === 'inProgress') counts.inProgress += 1;
    else counts.pending += 1;
  }
  return counts;
}

module.exports = {
  stateDir,
  statePath,
  readState,
  writeState,
  setPlan,
  getPlan,
  clearPlan,
  listThreads,
  summarize,
  normalizePlan,
  normalizeStep
};
