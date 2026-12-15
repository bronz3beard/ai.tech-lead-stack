import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Skills tell agents to run stack tools with ./.ai/rtk-run (an agent's shell
// has no `rtk` alias). install.sh links a project's .ai to the stack's .ai, so
// the one committed wrapper must reach the stack's scripts/rtk-run.sh.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const wrapper = path.join(repoRoot, '.ai/rtk-run');
const scratch = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const run = (cwd, args) =>
  spawnSync('./.ai/rtk-run', args, { cwd, encoding: 'utf8' });

/** A stack whose scripts/rtk-run.sh prints its arguments and exits 3. */
function fakeStack(t) {
  const stack = scratch(t, 'tls-stack-');
  fs.mkdirSync(path.join(stack, '.ai'));
  fs.mkdirSync(path.join(stack, 'scripts'));
  fs.copyFileSync(wrapper, path.join(stack, '.ai/rtk-run'));
  fs.writeFileSync(path.join(stack, 'scripts/rtk-run.sh'), 'printf "[%s]" "$@"; exit 3\n');
  return stack;
}

test('the stack .ai/rtk-run is executable and tracked, not gitignored', () => {
  assert.ok(fs.statSync(wrapper).mode & 0o111, 'not executable');
  const ignored = spawnSync('git', ['check-ignore', '-q', '.ai/rtk-run'], { cwd: repoRoot });
  assert.equal(ignored.status, 1, '.ai/rtk-run is gitignored');
});

test('through a linked .ai it passes every argument and the exit code', (t) => {
  const stack = fakeStack(t);
  const project = scratch(t, 'tls-project-');
  // What install.sh's safe_ln does, twice: a re-run changes nothing.
  for (let i = 0; i < 2; i += 1)
    execFileSync('ln', ['-nfs', path.join(stack, '.ai'), '.ai'], { cwd: project });
  const result = run(project, ['run', 'a tool', '--flag']);
  assert.equal(result.stdout, '[run][a tool][--flag]');
  assert.equal(result.status, 3);
});
