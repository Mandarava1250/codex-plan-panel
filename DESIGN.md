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

The classification is explicit in the app's file editor resolver:

```js
getTextFileEditor(path) {
  const kind = classify(path);
  if (kind === "markdown") return { kind: "markdown" };
  if (kind === "plain-text") return { kind: "pierre", language: "text" };
  ...
}
```

`kind: "pierre"` is the raw source editor; `kind: "markdown"` is a separate
tab kind rendered through the Codex page renderer (`M.xU`, which takes a
`pageId`). A `.md` file therefore opens as a rendered document, and the
`onShowSource` prop on the tab is what toggles to the raw source.

The extension mapping agrees: `.md` is not in the artifact-extension table
(`csv`, `docx`, `ipynb`, `pdf`, `pptx`, `tex`, `tsv`, `xlsx`), so a Markdown
file is classified by its mime type rather than by an artifact type.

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

### Reaching the app-tools pipe

The Codex app serves its app tools over a named pipe
(`\\.\pipe\codex-app-tools-<uuid>`) and also over a local MCP socket at
`<pipePath>.mcp`. Both are guarded by a token that the app generates with
`randomBytes(32)`.

The token is injected into the environment of the **bundled**
`codex-app-tools@openai-bundled` plugin only:

```js
env: { [d.dp]: y.pipePath, [d.i]: y.token, WSLENV: ... }
```

where `d.dp` is `"CODEX_APP_TOOLS_PIPE_PATH"` and `d.i` is
`"CODEX_APP_TOOLS_TOKEN"`. The `.mcp` socket path is Unix-only
(`if ("win32" === process.platform) return null;`), so on Windows the pipe is
the only route and the token is required.

For a third-party plugin, the app forwards `CODEX_APP_TOOLS_PIPE_PATH` through
the `env_vars` passthrough but does not forward the matching token, so the
pipe rejects the request with `Unauthorized app tool request`.

That means a plugin cannot drive the app-tools pipe directly on Windows.

The supported way for a plugin to make the app open something is the app
server's own extension mechanism: the plugin declares an MCP server, and the
app routes `tools/call` for it through the host. The `open_in_codex` tool
belongs to that host catalog, so the plugin asks the app to open a tab by
making the same host call the bundled plugin makes, with the plugin's own
server name and namespace.

`server/codex-tabs.js` implements that call, and `server/codex-app-bridge.mjs`
relays the request over the pipe. When the app does not expose the bridge the
plugin degrades gracefully: the plan state and the Markdown document are still
written, and the panel is still served, so the user can open the document from
the panel link instead.

### What `open_in_codex` actually is

`open_in_codex` is defined in the Codex webview bundle (the renderer), next to
the other conversation toolbar actions (`open_browser`, `open_terminal`,
`read_thread_terminal`). It is registered as an app action with the schema
`windows.tabs.open` and is dispatched through `enqueueForThread`:

```js
await n.enqueueForThread({
  action: { type: "windows.tabs.open", windowId: "current", ...target, threadId },
  sourceHostId, sourceThreadId, targetThreadId
});
```

It does not appear in the app-server method catalog
(`codex app-server generate-json-schema` lists no tab or panel method) and it
does not appear in the `codex_app` app-tools namespace, whose tools are the
thread, project and automation set (`create_thread`, `delete_thread`,
`set_thread_speed`, `send_message_to_thread`, `fork_thread`, `handoff_thread`,
`move_thread_to_project`, `automation_update`).

So a plugin cannot invoke `open_in_codex` directly on any platform. The
plugin therefore drives the tab through the two paths that are available to
it:

1. **The plan document** is written to `PLAN.md` in the thread workspace and
   opened by the user from the panel's link, using the Codex file manager,
   which renders `.md` as a document.
2. **The panel itself** is a page served over loopback that the user opens in
   a Codex browser tab; the plugin prints the URL and the app opens it when
   the app-tools bridge is available.

Both keep the rendering inside the ChatGPT process tree, which is the point of
the requirement that the plugin's runtime hang off ChatGPT rather than spawn a
separate application.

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
