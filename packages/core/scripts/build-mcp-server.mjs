#!/usr/bin/env node
/**
 * Builds dist/mcp-server.mjs, the `tech-lead-stack` command the npm package
 * runs (src/cli/main.ts): the MCP server, plus subcommands such as `doctor`.
 */
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outfile = path.join(core, 'dist/mcp-server.mjs');

await build({
  // The command dispatcher: no arguments starts the MCP server.
  entryPoints: [path.join(core, 'src/cli/main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
});
