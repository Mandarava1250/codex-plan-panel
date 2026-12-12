'use strict';

// Builds the compact plan shown in the floating panel.
//
// The panel is small, so long steps are shortened and a plan with many steps
// is condensed to the steps that still matter. The full plan is always kept in
// the state file and is what the bottom button opens.

const MAX_DISPLAY_STEPS = 7;
const PENDING_SHOWN = 2;
const MAX_STEP_CHARS = 68;

function clampText(text, max) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const body = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${body.trimEnd()}\u2026`;
}

// Collapses markdown-ish prefixes that agents often leave on step text.
function tidyStep(text) {
  let out = String(text)
    .replace(/^\s*[-*\u2022]\s+/, '')
    .replace(/^\s*\d+[.)]\s+/, '')
    .replace(/^\s*#+\s*/, '')
    .replace(/\s*[`*_]{1,3}([^`*_]+)[`*_]{1,3}/g, '$1')
    .trim();
  if (out.endsWith('.')) out = out.slice(0, -1);
  return out;
}

// Keeps the panel readable: the in-progress step, the next pending steps, and
// the most recent completed steps all stay visible. Anything else is folded
// into a count so the window never grows without bound.
function buildDisplayPlan(plan) {
  const items = plan.map((item) => ({ ...item, step: tidyStep(item.step) }));

  const completed = items.filter((item) => item.status === 'completed');
  const active = items.filter((item) => item.status === 'inProgress');
  const pending = items.filter((item) => item.status === 'pending');

  const keep = new Set();
  active.forEach((item) => keep.add(item));
  pending.slice(0, PENDING_SHOWN).forEach((item) => keep.add(item));

  // Fill the remaining budget with the most recent completed steps.
  let budget = MAX_DISPLAY_STEPS - keep.size;
  for (const item of completed.slice().reverse()) {
    if (budget <= 0) break;
    keep.add(item);
    budget -= 1;
  }

  // Preserve the original ordering of the selected steps.
  const selected = items.filter((item) => keep.has(item));

  const hidden = items.filter((item) => !keep.has(item));
  const hiddenCompleted = hidden.filter((item) => item.status === 'completed').length;
  const hiddenPending = hidden.length - hiddenCompleted;

  return {
    steps: selected.map((item) => ({ ...item, step: clampText(item.step, MAX_STEP_CHARS) })),
    hiddenCompleted,
    hiddenPending
  };
}

module.exports = { buildDisplayPlan, clampText, tidyStep, MAX_DISPLAY_STEPS, PENDING_SHOWN, MAX_STEP_CHARS };
