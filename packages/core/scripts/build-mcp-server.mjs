#!/usr/bin/env node
/**
 * Builds dist/mcp-server.mjs, the `tech-lead-stack` command the npm package
 * runs (src/cli/main.ts): the MCP server, plus subcommands such as `doctor`;
 * and dist/eval-harness.mjs, the eval-harness skill's program.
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

// TypeScript goes inside this file: as a dependency it would add 24 MB to
// every install, and only this program needs it.
await build({
  entryPoints: [path.join(core, 'scripts/eval-harness.ts')],
  outfile: path.join(core, 'dist/eval-harness.mjs'),
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'esm',
  external: ['zod', 'yaml', 'dotenv'],
  // TypeScript is CommonJS: it needs these three names, which an ES module lacks.
  banner: {
    js: "import { createRequire as tlsRequire } from 'node:module'; import { fileURLToPath as tlsPath } from 'node:url'; const require = tlsRequire(import.meta.url); const __filename = tlsPath(import.meta.url); const __dirname = tlsPath(new URL('.', import.meta.url));",
  },
});
