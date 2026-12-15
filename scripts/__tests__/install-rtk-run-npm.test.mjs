import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { removeOwned } from '../../packages/core/src/install/copies.mjs';
import { SWITCH_DOC, rtkRunPath, writeRtkRunStub } from '../../packages/core/src/install/rtk-run.mjs';

// The npm package ships no scripts/, so npm init's ./.ai/rtk-run must fail
// clearly instead of being missing or silently doing nothing.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('the npm .ai/rtk-run is executable, fails clearly, and uninstall removes it', (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-npm-project-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, '.git'));
  const manifest = { version: null, files: {} };
  assert.equal(writeRtkRunStub({ projectDir: project, manifest }), 'written');
  assert.equal(writeRtkRunStub({ projectDir: project, manifest }), 'same');
  assert.equal(fs.statSync(rtkRunPath(project)).mode & 0o777, 0o755);

  const result = spawnSync('./.ai/rtk-run', ['list'], { cwd: project, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.equal(
    result.stderr,
    `rtk-run needs a cloned stack (scripts are not in the npm package): ${SWITCH_DOC}\n`
  );

  removeOwned({ manifest, apply: true });
  assert.deepEqual(fs.readdirSync(project), ['.git'], 'uninstall left .ai behind');
});

test('the link in its message names a heading of the switch guide', () => {
  const [file, anchor] = SWITCH_DOC.split('/blob/main/')[1].split('#');
  const slugs = fs
    .readFileSync(path.join(repoRoot, file), 'utf8')
    .match(/^#+ .+$/gm)
    .map((h) => h.replace(/^#+ /, '').toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-'));
  assert.ok(slugs.includes(anchor), `${file} has no heading for #${anchor}`);
});
