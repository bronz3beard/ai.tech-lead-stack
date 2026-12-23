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
// Any spelling or case: SLM-Gate, slm_gate, SML Gate, small-language-model-gate.
const GATEWAY =
  /slm[-_ ]?gate|sml gate|small-language-model-gate|mcp-gate|TLS_ADAPTER/i;

test('no-gateway-names: every spelling of a gateway name is caught', () => {
  for (const sample of [
    'SLM-Gate',
    'slm_gate',
    'SLMGate',
    'SML Gate',
    'small-language-model-gate',
    'MCP-Gate',
    'tls_adapter',
  ])
    assert.match(sample, GATEWAY);
});

test('no-gateway-names: the toolbox code and skills name no gateway', () => {
  const problems = [];
  for (const file of repoFiles(SCOPE).filter((f) => !SKIPPED.test(f)))
    fs.readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const name = line.match(GATEWAY)?.[0];
        if (name)
          problems.push(`no-gateway-names: ${file}:${i + 1} names ${name}`);
      });
  assert.deepEqual(problems, []);
});
