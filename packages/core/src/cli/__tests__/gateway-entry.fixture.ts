// The shape of a real gateway entry: its DOWNSTREAM_MCP starts the toolbox
// from a clone. The one non-test file that may name a gateway product (D-15).
export const GATEWAY = 'slm-gate';

const starting = (server: object) => ({
  command: 'node',
  args: ['/Users/you/code/slm-gate/dist/cli.js', 'mcp'],
  env: { DOWNSTREAM_MCP: JSON.stringify(server), TLS_ADAPTER: 'on' },
});
export const gatewayEntry = starting({
  command: 'node',
  args: ['/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs'],
});
export const gatewayEntryFromNpm = starting({
  command: 'npx',
  args: ['-y', 'tech-lead-stack@2'],
});
export const emptyGatewayEntry = { command: 'node', args: gatewayEntry.args };
