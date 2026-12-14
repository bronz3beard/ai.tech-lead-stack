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
  const own = args.includes('--file') ? [] : ['--file', file];
  const script = ['scripts/control-ladder.sh', ...args, ...own];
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
  test(`${args[0]} refuses without a terminal, before reading the ladder`, () => {
    const r = run(...args);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /needs a terminal you opened yourself/);
    assert.equal(r.same, true);
    const missing = path.join(os.tmpdir(), `no-ladder-${process.pid}.json`);
    const m = run(...args, '--file', missing); // a read first would exit 2
    assert.equal(m.status, 1, m.stderr);
    assert.match(m.stderr, /needs a terminal you opened yourself/);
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

/** The same, inside a pseudo-terminal from BSD `script`; stdin is /dev/null. */
function runInTerminal(home, ...args) {
  const file = path.join(home, 'ladder.json');
  fs.copyFileSync(seed, file);
  const command = [
    'bash',
    'scripts/control-ladder.sh',
    ...args,
    '--file',
    file,
  ];
  const r = spawnSync('script', ['-q', '/dev/null', ...command], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: home },
  });
  const same = fs.readFileSync(file, 'utf8') === fs.readFileSync(seed, 'utf8');
  return { ...r, same };
}

const bsdScript =
  process.platform === 'darwin' ? {} : { skip: 'needs BSD script' };
const tempHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-home-'));

test('in a terminal, a missing git user.name is exit 2', bsdScript, () => {
  const r = runInTerminal(tempHome(), 'activate', 'CL-TYPE');
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stdout, /git config user.name is not set/);
  assert.equal(r.same, true);
});

test('in a terminal, no answer writes nothing', bsdScript, () => {
  const home = tempHome();
  fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = Owner\n');
  // CL-CAPABILITY stays proposed on the committed ladder (section 6.2).
  const r = runInTerminal(home, 'activate', 'CL-CAPABILITY');
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /"id": "CL-CAPABILITY"/);
  assert.equal(r.same, true);
});
