// Every environment variable the toolbox code reads is in .env.example, as a
// setting or marked CI-only, so nobody has to read the code to find it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles, root } from '../lib/text-guard.mjs';

const CODE = /\.(ts|tsx|mjs|js|cjs)$/;
const SKIPPED = /\.test\.|__tests__\//;
// `process.env.NAME`, and reads through a local binding: `env.NAME`, `env['NAME']`.
const READ =
  /\benv(?:\.([A-Z][A-Z0-9_]+)|\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\])/g;

test('env-documented: every variable the toolbox reads is in .env.example', () => {
  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  const problems = new Set();
  for (const file of repoFiles([
    'packages/core/src',
    'scripts',
    'integrations',
  ]))
    if (CODE.test(file) && !SKIPPED.test(file))
      for (const m of fs
        .readFileSync(path.join(root, file), 'utf8')
        .matchAll(READ)) {
        const name = m[1] ?? m[2];
        if (!new RegExp(`\\b${name}\\b`).test(example))
          problems.add(`env-documented: ${name} is read but not documented`);
      }
  assert.deepEqual([...problems].sort(), []);
});
