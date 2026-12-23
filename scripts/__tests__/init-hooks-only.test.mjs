import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Codex and Antigravity are hooks-only editors. Run from the built bundle
// (`pnpm mcp:build`) with a scratch HOME that holds only ~/.codex.
const bundle = fileURLToPath(
  new URL('../../packages/core/dist/mcp-server.mjs', import.meta.url)
);

function cli(t, ...args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-hooks-only-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.codex'));
  const env = { ...process.env, HOME: home, DATABASE_URL: '', DIRECT_URL: '' };
  return spawnSync(process.execPath, [bundle, ...args], {
    cwd: home,
    encoding: 'utf8',
    env,
  });
}

test('init --ide codex plans no MCP edit and names it hooks-only', (t) => {
  const run = cli(
    t,
    'init',
    '--ide',
    'codex',
    '--dry-run',
    '--no-rtk',
    '--no-project'
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Codex: hooks only/);
  assert.doesNotMatch(run.stdout, /add the toolbox/);
});

test('init refuses a name no editor has, and offers the hooks-only ones', (t) => {
  const run = cli(t, 'init', '--ide', 'nope', '--dry-run');
  assert.equal(run.status, 2);
  assert.match(
    run.stderr,
    /Unknown editor "nope"\. Choose from: .*codex, antigravity/
  );
});

test('doctor lists an installed hooks-only editor, and skips an absent one', (t) => {
  const { checks } = JSON.parse(cli(t, 'doctor', '--json').stdout);
  const codex = checks.find((c) => c.id === 'codex-hooks');
  assert.match(codex?.title ?? '', /Codex: hooks only/);
  assert.ok(!checks.some((c) => c.id === 'antigravity-hooks'));
});
