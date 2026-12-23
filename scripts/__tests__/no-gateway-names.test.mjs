// The toolbox names no gateway product (D-15): a gateway gets the entry that
// `mcp-entry` prints and is never recognised by its name. Tests may name one
// (they check that tls leaves it alone), and so may the one fixture of a real
// entry. The allowlist file lists the docs that still name one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles, root } from '../lib/text-guard.mjs';

const SCOPE = [
  'install.sh',
  '.env.example',
  'AGENTS.md',
  'ONBOARDING.md',
  'packages/core/src',
  'scripts',
  '.ai',
  '.agents',
];
const SKIPPED =
  /\.test\.|^packages\/core\/src\/cli\/__tests__\/gateway-entry\.fixture\.ts$|^scripts\/__tests__\/guard-allowlists\.json$/;
const TERMS = ['slm-gate', 'TLS_ADAPTER'];

test('no-gateway-names: the toolbox code and skills name no gateway', () => {
  const problems = [];
  for (const file of repoFiles(SCOPE).filter((f) => !SKIPPED.test(f)))
    fs.readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const term of TERMS)
          if (line.includes(term))
            problems.push(`no-gateway-names: ${file}:${i + 1} names ${term}`);
      });
  assert.deepEqual(problems, []);
});
