import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `init --design/--pm/--hr` end to end, from the bundle `pnpm mcp:build`
// writes, with a scratch HOME and no terminal (so nothing can be asked).
const bundle = fileURLToPath(
  new URL('../../packages/core/dist/mcp-server.mjs', import.meta.url)
);
const blanked = Object.fromEntries(
  ['DATABASE_URL', 'DIRECT_URL', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'].map(
    (k) => [k, '']
  )
);

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-packs-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cli = (...args) =>
    spawnSync(
      process.execPath,
      [bundle, 'init', '--no-rtk', '--no-project', ...args],
      {
        cwd: home,
        encoding: 'utf8',
        env: { ...process.env, ...blanked, HOME: home },
      }
    );
  const packs = () =>
    JSON.parse(
      fs.readFileSync(
        path.join(home, '.tech-lead-stack/installed.json'),
        'utf8'
      )
    ).packs;
  return { cli, packs };
}

test('a first init installs Developer, plus the packs its flags name', (t) => {
  const { cli, packs } = setup(t);
  const run = cli('--yes', '--pm');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(
    packs(),
    ['developer', 'pm'],
    'init --pm did not record the pm pack'
  );
  assert.match(run.stdout, /Packs: Developer, Product managers/);
});

test('init --hr on an install adds the pack and asks nothing', (t) => {
  const { cli, packs } = setup(t);
  assert.equal(cli('--yes', '--design').status, 0);
  // No --yes and no terminal: before packs this stopped with "needs answers".
  const run = cli('--hr');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(packs(), ['developer', 'design', 'hr']);
  // A plain init keeps what is installed.
  assert.equal(cli('--yes').status, 0);
  assert.deepEqual(packs(), ['developer', 'design', 'hr']);
});

test('--dry-run records nothing, and a first init still asks', (t) => {
  const { cli, packs } = setup(t);
  assert.equal(cli('--pm', '--dry-run').status, 0);
  assert.throws(packs, /ENOENT/);
  assert.equal(
    cli('--pm').status,
    2,
    'a first init with no terminal must still stop'
  );
});
