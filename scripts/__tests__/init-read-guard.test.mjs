// `init` and the read guard, from the built bundle, in a scratch HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adapterFor } from '../../packages/core/src/install/editors/index.mjs';

const inputs = JSON.parse(
  fs.readFileSync(new URL('fixtures/hook-inputs.json', import.meta.url), 'utf8')
);
const bundle = fileURLToPath(
  new URL('../../packages/core/dist/mcp-server.mjs', import.meta.url)
);

/** Runs `init --ide claude-code --yes` in a new home, after `prepare(home)`. */
function init(t, prepare = () => {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-guard-init-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  prepare(home);
  const env = { ...process.env, HOME: home, DATABASE_URL: '', DIRECT_URL: '' };
  delete env.CLAUDE_CONFIG_DIR;
  const args = ['init', '--ide', 'claude-code', '--yes', '--no-rtk'];
  const run = spawnSync(process.execPath, [bundle, ...args, '--no-project'], {
    cwd: home,
    encoding: 'utf8',
    env,
  });
  const settings = path.join(home, '.claude/settings.json');
  const entries = () =>
    fs.existsSync(settings)
      ? (JSON.parse(fs.readFileSync(settings, 'utf8')).hooks?.PreToolUse ?? [])
      : [];
  return { home, run, entries };
}

test('the Claude Code adapter is registered', () => {
  assert.ok(adapterFor('claude-code'), 'claude-code adapter is not registered');
});

test('init puts the guard in its home, then writes the hook entry', (t) => {
  const { home, run, entries } = init(t);
  const hooks = path.join(home, '.tech-lead-stack/hooks');
  const guard = path.join(hooks, 'read-guard.mjs');
  if (entries().length > 0 && !fs.existsSync(guard))
    throw new Error('init wrote a hook entry before read-guard.mjs existed');
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /✓ Claude Code: read guard/);
  const node = fs.readFileSync(path.join(hooks, 'node-path'), 'utf8').trim();
  assert.equal(node, process.execPath);
  assert.deepEqual(
    entries().map((e) => e.hooks[0].command),
    [`"${node}" "${guard}" --editor claude-code`]
  );
});

test('init writes no hook entry when the guard cannot be put in place', (t) => {
  const { run, entries } = init(t, (home) => {
    fs.mkdirSync(path.join(home, '.tech-lead-stack'));
    fs.writeFileSync(path.join(home, '.tech-lead-stack/hooks'), 'in the way');
  });
  assert.deepEqual(entries(), []);
  assert.match(run.stdout, /✗ Claude Code: /);
});

test('the entry init wrote refuses a Read of the pack and allows ls, as the editor runs it', (t) => {
  const { home, entries } = init(t);
  const [command] = entries().map((e) => e.hooks[0].command);
  const answer = (input) =>
    spawnSync(command, {
      shell: true,
      input: JSON.stringify(input).replaceAll('<project>', home),
      encoding: 'utf8',
    }).stdout;
  const { refused, allowed } = inputs['claude-code'];
  assert.match(answer(refused), /"permissionDecision":"deny".*Use get_skills/);
  assert.equal(answer(allowed), '');
});
