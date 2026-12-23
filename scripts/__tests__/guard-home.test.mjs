// The read guard's home copy (packages/core/src/install/guard-home.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  guardFacts,
  smokeGuard,
} from '../../packages/core/src/install/editors/index.mjs';
import {
  copyReadGuard,
  guardHome,
} from '../../packages/core/src/install/guard-home.mjs';

const hooks = fileURLToPath(
  new URL('../../packages/core/hooks', import.meta.url)
);

test('copies the guard to ~/.tech-lead-stack/hooks, and again only when it changed', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const names = ['read-guard.mjs', 'toolbox-sources.json'];
  assert.deepEqual(await copyReadGuard({ home }), names);
  assert.equal(guardHome(home), path.join(home, '.tech-lead-stack', 'hooks'));
  for (const name of names)
    assert.equal(
      fs.readFileSync(path.join(guardHome(home), name), 'utf8'),
      fs.readFileSync(path.join(hooks, name), 'utf8')
    );
  assert.deepEqual(await copyReadGuard({ home }), []);

  // After an upgrade the copy is the old release's: it is replaced.
  fs.writeFileSync(path.join(guardHome(home), 'read-guard.mjs'), '// old\n');
  assert.deepEqual(await copyReadGuard({ home }), ['read-guard.mjs']);
  assert.deepEqual(fs.readdirSync(guardHome(home)).sort(), names);
});

test('doctor facts: the copy, the recorded node and one test call', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-facts-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  assert.equal((await guardFacts(home)).present, false);
  await copyReadGuard({ home });
  const script = path.join(guardHome(home), 'read-guard.mjs');
  assert.equal(smokeGuard({ node: process.execPath, script }), null);
  assert.match(smokeGuard({ node: '/no/such/node', script }), /ENOENT/);

  const unrecorded = await guardFacts(home);
  assert.deepEqual(
    { ...unrecorded, used: null },
    {
      used: null,
      present: true,
      current: true,
      node: null,
      nodeFound: false,
      smoke: null,
    }
  );
  fs.writeFileSync(path.join(guardHome(home), 'node-path'), process.execPath);
  const recorded = await guardFacts(home);
  assert.equal(recorded.node, process.execPath);
  assert.equal(recorded.nodeFound, true);
  assert.equal(recorded.smoke, null);
});
