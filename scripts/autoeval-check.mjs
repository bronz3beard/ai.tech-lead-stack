#!/usr/bin/env node
/**
 * @file autoeval-check.mjs
 * @description Wrapper script for autoeval-check.ts to maintain CLI compatibility.
 * It runs in the project the user is in, so it takes the script and tsx from
 * the toolbox, and starts no shell: each argument is passed on as it is.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const tsx = createRequire(import.meta.url).resolve('tsx/cli');
const script = fileURLToPath(new URL('./autoeval-check.ts', import.meta.url));
const { status, error } = spawnSync(
  process.execPath,
  [tsx, script, ...process.argv.slice(2)],
  { stdio: ['ignore', 'inherit', 'inherit'] }
);
if (error) console.error(error.message);
process.exit(status ?? 1);
