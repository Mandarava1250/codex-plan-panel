# Plan Panel

A Codex desktop app plugin that keeps the agent's plan visible while it works.
The plan lives in a panel hosted by the Codex app itself, and the full plan
opens as a rendered document in the Codex display-tabs sidebar.

![The plan panel](docs/panel-light.png)

## What it does

- **Shows the plan inside Codex.** The panel is a Codex tab next to the
  conversation, so it moves and closes with the app and shares its styling.
- **Summarizes long plans.** The panel keeps the recent completed steps, the
  in-progress step and the next steps; anything else is folded into a count.
  Step text is shortened to fit the narrow panel.
- **Strikes through finished steps.** Completed steps stay visible with a
  strikethrough, so you can still see what the task covered.
- **Opens the complete plan as a document.** The bottom button opens the plan
  as a formatted Markdown document in the Codex display-tabs sidebar, rendered
  in reading mode rather than as raw source.

## Install

The plugin ships as a local Codex marketplace.

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

That registers the marketplace, installs the plugin, and prints a reminder to
restart the Codex desktop app so it picks up the plugin and its MCP server.

To remove it:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
```

There is no extra runtime to install. The panel is served over loopback by the
plugin's MCP server process and rendered by Codex itself.

## How the agent uses it

The plugin registers six MCP tools:

| Tool | Purpose |
| --- | --- |
| `plan_set` | Publish the plan. Also opens the panel. |
| `plan_update` | Mark steps `completed` or `inProgress`. |
| `plan_clear` | Remove the plan when the task is done. |
| `plan_get` | Read the current plan and its counts. |
| `panel_open` | Show the panel tab on demand. |
| `plan_open_full` | Open the full plan as a document in the sidebar. |

The bundled `plan-panel` skill tells the agent when to publish a plan, to keep
step statuses current as work proceeds, and to clear the plan when finished.
Ask for it directly, or let the agent pick it up for multi-step work:

> Show my plan in a panel and keep it updated as you work.

## How it fits together

```
agent  --plan_set / plan_update-->  MCP server (stdio, child of Codex)
                                      |  writes plan-state.json
                                      |  writes PLAN.md into the thread cwd
                                      |  serves the panel over HTTP
                                      v
                              127.0.0.1:<port>/panel
                                      ^
                                      |  opened as a Codex browser tab
                               ChatGPT renderer
```

The panel polls `/api/state` and re-renders when the plan changes. The full
plan is written to `PLAN.md` in the thread's working directory and opened
through the Codex app's own `open_in_codex` tool, so the document appears in the
display-tabs sidebar as rendered Markdown.

See [DESIGN.md](DESIGN.md) for the research notes behind these choices.

## Layout

```
Codex Plan-panel/
|-- .agents/plugins/marketplace.json   marketplace manifest
|-- install.ps1                        installer / uninstaller
|-- DESIGN.md                          research notes on the Codex internals
`-- plugins/plan-panel/
    |-- .codex-plugin/plugin.json      plugin manifest
    |-- .mcp.json                      MCP server registration
    |-- skills/plan-panel/SKILL.md     agent instructions
    |-- server/
    |   |-- mcp-server.js              stdio JSON-RPC MCP server
    |   |-- panel-server.js            loopback HTTP server for the panel
    |   |-- plan-store.js              shared plan state (file-backed)
    |   |-- plan-summarize.js          compact-plan construction
    |   |-- plan-document.js           markdown rendering of the plan
    |   |-- plan-document-writer.js    writes PLAN.md into the workspace
    |   |-- thread-workspace.js        resolves the thread working directory
    |   |-- codex-tabs.js              opens tabs through the Codex app
    |   `-- codex-app-bridge.mjs       native-pipe bridge to the Codex app
    `-- panel/
        |-- index.html                 panel markup
        |-- panel.js                   panel behaviour
        |-- panel.css                  panel styling
        `-- chatgpt-tokens.css         ChatGPT design tokens
```

## Notes and limits

- The panel is a Codex tab, not a separate floating window. Codex can detach
  a tab into its own window if you want it out of the way.
- The panel needs the Codex app to expose its app-tools pipe. When the pipe is
  unavailable the panel still serves over loopback and the plan state still
  updates; only the automatic tab opening is skipped.
- Plan state lives in `~/.codex-plan-panel/plan-state.json` and is keyed by
  thread id. The panel shows the most recently updated plan.
- The plan document is written to `PLAN.md` in the thread's working directory.
  It is a generated file; add it to `.gitignore` if you work in a repository.

## Verification

The MCP server is exercised end to end over the real MCP stdio framing:
initialize, tool listing, publish, update, read and clear. The panel server is
exercised over HTTP for its state endpoint, static assets and path traversal
handling.
