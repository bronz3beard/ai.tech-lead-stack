import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// rtk-run.sh refuses to run a tool until an agent has recorded mission
// alignment (.ai/.mission-alignment.json). Listing tools and reading help run
// nothing, so they work in a fresh project too.
const script = fileURLToPath(new URL('../rtk-run.sh', import.meta.url));
const ALIGNMENT = /Mission alignment not recorded yet/;
const fresh = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-fresh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const run = (cwd, args) => spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8' });

test('list and help skip the mission-alignment check', (t) => {
  const project = fresh(t);
  const list = run(project, ['list']);
  assert.equal(list.status, 0, list.stdout);
  assert.match(list.stdout, /validate-skills/);
  for (const flag of ['--help', '-h']) {
    const help = run(project, ['run', flag]);
    assert.equal(help.status, 0, help.stdout);
    assert.match(help.stdout, /Usage: rtk run <tool_name>/);
  }
  // Proxied to the rtk binary's own help, which may be absent here: only the
  // alignment refusal matters.
  for (const flag of ['--help', '-h', 'help'])
    assert.doesNotMatch(run(project, [flag]).stdout, ALIGNMENT);
});

test('running a tool still needs mission alignment', (t) => {
  const result = run(fresh(t), ['run', 'validate-skills']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, ALIGNMENT);
});
