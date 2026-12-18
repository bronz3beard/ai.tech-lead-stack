#!/usr/bin/env node
/**
 * Builds dist/mcp-server.mjs, the `tech-lead-stack` command the npm package
 * runs (src/cli/main.ts): the MCP server, plus subcommands such as `doctor`.
 *
 * The toolbox runs on developers' machines and never reads the database: its
 * metrics go to the web app over HTTP with an agent token. So the build fails
 * if the bundle would include the database client or a database driver.
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outfile = path.join(core, 'dist/mcp-server.mjs');

const DATABASE_IMPORT = /^(@prisma\/|pg$|pg\/)/;
const DATABASE_MODULE = /(^|\/)src\/lib\/prisma\.ts$/;

const result = await build({
  // The command dispatcher: no arguments starts the MCP server.
  entryPoints: [path.join(core, 'src/cli/main.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  metafile: true,
});

const found = new Set();
for (const [file, input] of Object.entries(result.metafile.inputs)) {
  if (DATABASE_MODULE.test(file)) found.add(file);
  for (const imported of input.imports) {
    if (DATABASE_IMPORT.test(imported.path)) {
      found.add(`${file} imports ${imported.path}`);
    }
  }
}

if (found.size > 0) {
  fs.rmSync(outfile, { force: true });
  console.error(
    'The toolbox must not read the database, but the bundle includes:\n  ' +
      [...found].join('\n  ')
  );
  process.exit(1);
}
