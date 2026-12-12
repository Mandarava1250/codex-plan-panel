# Design notes

Research notes for the Codex desktop internals this plugin integrates with.
Recorded so the implementation choices are traceable.

## Where the plan state lives

Codex records plans in the session rollout files under
`$CODEX_HOME/sessions/<year>/<month>/<day>/rollout-<timestamp>-<threadId>.jsonl`.
The `session_meta` line carries `cwd`, `session_id` and `thread_source`.

The thread's working directory is also available in the Codex thread database
(`$CODEX_HOME/state_5.sqlite`, table `threads`, column `cwd`). Both are used by
`server/thread-workspace.js` to resolve where the plan document is written.

## Opening the full plan in the display-tabs sidebar

The Codex desktop app exposes a `open_in_codex` tool that opens content in a
Codex panel tab (`windows.tabs.open`). Its `target` union accepts:

```
{ type: "file",  path: string, line?: number }
{ type: "page",  pageId: string }
{ type: "browser", url?: string, tabId?: string }
{ type: "terminal", sessionId?: string }
{ type: "review", baseBranch: string, view?: "branch", path?: string }
```

`placement` accepts `"right"` (or `"bottom"`, which is mapped to `"right"`).
When `threadId` is omitted the call targets the calling thread.

For a `file` target the app resolves the path relative to the thread's cwd and
opens it as a workspace file tab.

### Why a `.md` file renders as a document

The file viewer classifies content by mime type. Its resolution order includes
`text/markdown` -> `"markdown"`, which selects the markdown viewer rather than
the plain text editor. The markdown viewer renders the document and exposes a
source toggle (`onShowSource`), so the file is shown as a formatted document by
default and not as raw Markdown source.

This is why `server/plan-document.js` writes the plan as Markdown and the
`open_in_codex` call targets that file, instead of shipping a bespoke HTML
window for the full-plan view.

## Hosting the panel under ChatGPT

The Codex desktop app is an Electron app (`ChatGPT.exe`). It hosts in-app
browser tabs itself; the app tracks those tabs under the `browser_local`
annotation surface and can detach a tab into its own OS window
(`popOutOsWindows`).

A standalone Electron panel is a separate process tree and shows up as its own
taskbar entry, which does not satisfy the requirement that the plugin's runtime
hang off ChatGPT. Instead the panel is:

1. an HTTP server owned by the plugin's MCP server process, and
2. opened as a Codex browser tab pointed at that localhost URL.

The renderer then lives inside the ChatGPT process tree rather than in a
separate Electron application.

## Panel state flow

```
agent  --plan_set / plan_update-->  MCP server (stdio)
                                      |  writes plan-state.json
                                      |  writes PLAN.md into the thread cwd
                                      |  serves the panel over HTTP
                                      v
                              127.0.0.1:<port>/panel
                                      ^
                                      |  loaded as a Codex browser tab
                               ChatGPT renderer
```

The panel polls `/api/state` and re-renders when the plan changes.

## Design tokens

The Codex webview bundle defines the app's own palette using `light-dark()`
over a `--gray-*` / `--alpha-*` scale, exposed as `--app-color-*` semantic
tokens. `panel/chatgpt-tokens.css` mirrors that scale so the panel matches the
surrounding app instead of looking like a foreign overlay.
