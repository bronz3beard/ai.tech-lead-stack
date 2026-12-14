// L2c: activate and retire refuse without a terminal and never touch the file.
// stdin carries the right answer, so only the TTY check can stop the write.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const seed = path.join(repoRoot, '.ai/control-ladder.json');

/** Runs the wrapper with piped stdio (no TTY) on a temp copy of the seed. */
function run(...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-cli-'));
  const file = path.join(dir, 'ladder.json');
  fs.copyFileSync(seed, file);
  const script = ['scripts/control-ladder.sh', ...args, '--file', file];
  const r = spawnSync('bash', script, {
    cwd: repoRoot,
    encoding: 'utf8',
    input: 'CL-TYPE\n',
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
  const same = fs.readFileSync(file, 'utf8') === fs.readFileSync(seed, 'utf8');
  return { ...r, same };
}

for (const args of [
  ['activate', 'CL-TYPE'],
  ['retire', 'CL-TYPE', '--reason', 'x'],
]) {
  test(`valid ${args[0]} arguments reach the action`, () => {
    const r = run(...args);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /is wired up in the next slice/);
    assert.equal(r.same, true);
  });
}

const day = ['--today', '2026-13-40'];
for (const [name, args, message] of [
  ['retire with no --reason', ['retire', 'X'], /needs --reason/],
  ['activate with --reason', ['activate', 'X', '--reason', 'x'], /no --reason/],
  ['activate with a bad date', ['activate', 'X', ...day], /not a date/],
  ['retire with a bad date', ['retire', 'X', '--reason', 'x', ...day], /date/],
  ['an unknown command', ['promote', 'X'], /usage: control-ladder/],
]) {
  test(`${name} is a usage error`, () => {
    const r = run(...args);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
    assert.equal(r.same, true);
  });
}
