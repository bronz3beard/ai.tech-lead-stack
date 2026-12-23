import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A scratch HOME must not reach the profile of the shell that runs the tests.
delete process.env.CLAUDE_CONFIG_DIR;

// npm `init` and `uninstall` end to end, from the bundle `pnpm install` builds,
// with a scratch HOME and a fake git project (init only checks .git exists).
const bundle = fileURLToPath(new URL('../../packages/core/dist/mcp-server.mjs', import.meta.url));
const blanked = Object.fromEntries(
  ['DATABASE_URL', 'DIRECT_URL', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'].map((k) => [k, ''])
);
const scratch = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

function setup(t) {
  const home = scratch(t, 'tls-home-');
  const project = scratch(t, 'tls-project-');
  fs.mkdirSync(path.join(project, '.git'));
  const cli = (...args) =>
    spawnSync(process.execPath, [bundle, ...args], {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, ...blanked, HOME: home },
    });
  return { project, cli };
}

test('init writes .ai/rtk-run once, and uninstall --apply removes it', (t) => {
  const { project, cli } = setup(t);
  const runner = path.join(project, '.ai/rtk-run');
  assert.equal(cli('init', '--yes', '--no-rtk').status, 0);
  const first = fs.readFileSync(runner, 'utf8');
  assert.ok(fs.statSync(runner).mode & 0o111, 'not executable');
  assert.match(cli('init', '--yes', '--no-rtk').stdout, /Stack tool runner: 0 copied, 1 already current/);
  assert.equal(fs.readFileSync(runner, 'utf8'), first);
  assert.equal(cli('uninstall', '--apply').status, 0);
  assert.ok(!fs.existsSync(path.join(project, '.ai')), 'uninstall left .ai behind');
});

test('the runner calls the same package as the MCP server init registers', (t) => {
  const { project, cli } = setup(t);
  assert.equal(cli('init', '--yes', '--no-rtk').status, 0);
  const runner = fs.readFileSync(path.join(project, '.ai/rtk-run'), 'utf8');
  // toolboxServer registers `npx -y tech-lead-stack@<major>`; the runner must
  // not pin an older exact version than the server whose skills name the flags.
  const manifest = new URL('../../packages/core/package.json', import.meta.url);
  const major = JSON.parse(fs.readFileSync(manifest, 'utf8')).version.split('.')[0];
  // A bundle older than the source writes the old runner: say how to rebuild.
  const src = fileURLToPath(new URL('../../packages/core/src', import.meta.url));
  const newest = Math.max(
    ...fs.readdirSync(src, { recursive: true }).map((f) => fs.statSync(path.join(src, f)).mtimeMs)
  );
  const stale = fs.statSync(bundle).mtimeMs < newest;
  const why = stale ? `the bundle is older than packages/core/src: run pnpm mcp:build first\n${runner}` : runner;
  assert.ok(runner.includes(`exec npx -y tech-lead-stack@${major} tool "$@"`), why);
});

test("init leaves a clone's linked .ai alone", (t) => {
  const { project, cli } = setup(t);
  const clone = scratch(t, 'tls-clone-ai-');
  fs.writeFileSync(path.join(clone, 'rtk-run'), 'clone wrapper\n');
  fs.symlinkSync(clone, path.join(project, '.ai'));
  assert.match(cli('init', '--yes', '--no-rtk').stdout, /\.ai is linked from a clone/);
  assert.equal(fs.readFileSync(path.join(clone, 'rtk-run'), 'utf8'), 'clone wrapper\n');
});

test('init writes nothing through a dangling .ai link', (t) => {
  const { project, cli } = setup(t);
  fs.symlinkSync(path.join(project, 'moved-clone/.ai'), path.join(project, '.ai'));
  assert.match(cli('init', '--yes', '--no-rtk').stdout, /\.ai\/rtk-run is missing there/);
  assert.ok(!fs.existsSync(path.join(project, 'moved-clone')), 'wrote through the link');
});

test('init writes nothing into a linked .ai that lacks the runner', (t) => {
  const { project, cli } = setup(t);
  const clone = scratch(t, 'tls-old-clone-ai-');
  fs.symlinkSync(clone, path.join(project, '.ai'));
  assert.match(cli('init', '--yes', '--no-rtk').stdout, /\.ai\/rtk-run is missing there/);
  assert.deepEqual(fs.readdirSync(clone), []);
});
