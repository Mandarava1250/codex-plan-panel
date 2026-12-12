'use strict';

// Prints the environment the Codex app hands to this plugin's MCP server.
// Useful when diagnosing the panel bridge: the app only exposes its
// app-tools pipe and token to servers that ask for them by name.

const names = [
  'CODEX_APP_TOOLS_PIPE_PATH',
  'CODEX_APP_TOOLS_TOKEN',
  'CODEX_ELECTRON_RESOURCES_PATH',
  'CODEX_HOME',
  'CODEX_CLI_PATH',
  'CODEX_MCP_NODE_PATH'
];

for (const name of names) {
  const value = process.env[name];
  const shown = value === undefined ? '(absent)' : value.length > 80 ? `${value.slice(0, 80)}...` : value;
  console.log(`${name} = ${shown}`);
}
