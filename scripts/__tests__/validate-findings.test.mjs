// P0a.2: validate-findings on findings.json files, with no model variables.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const entry = path.join(repoRoot, 'packages/core/scripts/validate-findings.ts');
const runners = {
  wrapper: ['bash', [path.join(repoRoot, 'scripts/validate-findings.sh')]],
  tsx: [process.execPath, ['--import', 'tsx', entry]],
};
const finding = {
  ...{ id: 'sec-1', source: 'security-audit', file: 'src/a.ts' },
  ...{ category: 'injection', severity: 'high', kind: 'mechanical' },
  evidence: 'Raw SQL built from the request body.',
};
/** Writes `.tls/output/<dir>/2026-12-13/findings.json` in a temp project. */
function write(dir, findings = [finding]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'findings-'));
  const file = path.join(root, '.tls/output', dir, '2026-12-13/findings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const generatedAt = '2026-12-13T10:00:00Z';
  const body = { schemaVersion: 1, source: 'security-audit', generatedAt };
  fs.writeFileSync(file, JSON.stringify({ ...body, findings }));
  return file;
}

for (const [name, [command, prefix]] of Object.entries(runners)) {
  const run = (...args) =>
    spawnSync(command, [...prefix, ...args], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });

  test(`${name}: a valid file passes`, () => {
    const r = run(write('security-audit'));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /findings\.json valid: 1 findings/);
  });

  test(`${name}: a schema error and a wrong directory fail`, () => {
    const bad = run(write('security-audit', [{ ...finding, kind: 'guess' }]));
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(
      bad.stdout,
      /::error file=.*findings\.json::findings\.0\.kind/
    );
    const moved = run(write('clean-code'));
    assert.equal(moved.status, 1, moved.stderr);
    assert.match(moved.stdout, /not the directory's clean-code/);
  });

  test(`${name}: no arguments is a usage error`, () => {
    const r = run();
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage: validate-findings/);
  });
}
