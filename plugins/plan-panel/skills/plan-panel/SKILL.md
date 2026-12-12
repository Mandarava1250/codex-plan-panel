---
name: plan-panel
description: "Publish the agent's plan into the Plan Panel, a tab hosted inside the Codex desktop app. Use when the task is multi-step, when the user asks to see or track a plan, or when progress on a long task should stay visible. Completed steps are struck through, and the panel button opens the full plan as a rendered document in the Codex display-tabs sidebar."
---

# Plan Panel

Show the user what the agent is doing in a panel hosted by the Codex desktop
app itself. The panel keeps completed steps visible with a strikethrough, and
its bottom button opens the complete plan as a document in the Codex
display-tabs sidebar.

## When to use this skill

Use it when:

- The task has three or more distinct steps and the work will take more than a
  few tool calls.
- The user asked to see a plan, a checklist, progress, or to track the work.
- You are already deep into a long task and the user would benefit from seeing
  what is left.

Do not use it for a single-step task or for tasks the user is actively watching
you execute. The panel is for work that runs long enough that the user wants a
persistent view of it.

## How it works

The plugin exposes five MCP tools:

| Tool | Use it for |
| --- | --- |
| `plan_set` | Publishing the plan for the first time. Also opens the panel. |
| `plan_update` | Marking steps completed or in progress. |
| `plan_clear` | Removing the plan when the task is finished. |
| `plan_get` | Reading the current plan state. |
| `plan_open_full` | Opening the complete plan as a document in the sidebar. |

The panel is a Codex tab, so it lives in the app's display-tabs sidebar next to
the conversation. The user can move it, detach it into its own window, or
close it like any other tab.

`plan_set` returns `panelUrl`, the loopback address the panel is served on.
When the app could not open the tab by itself, `panelOpened` is false and
`panelError` explains why. If the panel did not open, tell the user the URL so
they can open it in a Codex browser tab.

## Workflow

### 1. Publish the plan before you start

Once you have decided the steps, call `plan_set` before running the first
command.

```json
{
  "plan": [
    { "step": "Locate the auth module and its tests" },
    { "step": "Add token refresh to the session store" },
    { "step": "Cover the refresh path with tests" },
    { "step": "Run the suite and fix fallout" }
  ],
  "explanation": "Refreshing expired tokens"
}
```

Write each step as a short action phrase describing work, not narration.
Keep steps under roughly 80 characters so they stay readable in the narrow
panel. Use three to seven steps; longer plans are summarized in the panel, but
a focused plan is better than a summarized one.

### 2. Keep the status current

Call `plan_update` as soon as a step finishes, and when you begin the next one.
Do not batch status updates at the end of the turn. The point of the panel is
that the user sees progress as it happens.

```json
{
  "updates": [
    { "step": "Locate the auth module and its tests", "status": "completed" },
    { "step": "Add token refresh to the session store", "status": "inProgress" }
  ]
}
```

The `step` text must match the published step exactly. The tool reports any
step it could not match, so check the result and fix the wording instead of
guessing.

Exactly one step should be `inProgress` at a time. Steps the agent has not
reached stay `pending`.

### 3. Open the full plan when it is needed

The panel's bottom button already opens the complete plan as a rendered
document in the Codex sidebar. Call `plan_open_full` yourself when the user
asks to see the whole plan, for example when they want to read it or comment
on it. If the app cannot open the document for you, `plan_open_full` returns
the document path; pass that back to the user so they can open it from the
Codex file manager, which renders it as a document rather than as source.

### 4. Clear the plan when done

Call `plan_clear` once the task is complete and no further work remains, so the
panel does not keep a finished plan on screen.

## Rules

- Publish the plan only after you understand the task well enough to name the
  real steps. A plan made of guesses is worse than no plan.
- Never mark a step `completed` before the work is actually done and verified.
- Keep the published plan honest. If you discover the task needs different
  steps, publish the corrected plan with `plan_set`; the panel keeps the
  completion state of steps that are unchanged.
- Do not narrate the panel itself. The user can see it. Do not announce that a
  plan was published unless the user asked.
