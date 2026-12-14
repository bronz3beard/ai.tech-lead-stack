import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const wrapper = path.join(repoRoot, 'scripts/retro-validate.sh');

/** A temp repo with `.dev-team/retro/proposals/`; returns its path. */
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-validate-'));
  fs.mkdirSync(path.join(dir, '.dev-team/retro/proposals'), {
    recursive: true,
  });
  return dir;
}

// A fake git first on PATH: `check-ignore` exits with $FAKE_GIT_EXIT (0 = ignored; 128 = no repo).
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-validate-bin-'));
fs.writeFileSync(
  path.join(bin, 'git'),
  '#!/bin/sh\n[ "$FAKE_GIT_EXIT" = 128 ] && echo "fatal: not a git repository" >&2\nexit "$FAKE_GIT_EXIT"\n'
);
fs.chmodSync(path.join(bin, 'git'), 0o755);

/** Runs the wrapper in `cwd` with only PATH, HOME and the fake git's exit. */
function run(cwd, args, gitExit = '0') {
  const PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  const env = { PATH, HOME: process.env.HOME, FAKE_GIT_EXIT: gitExit };
  const r = spawnSync('bash', [wrapper, ...args], {
    cwd,
    encoding: 'utf8',
    env,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// A valid CategoryPass (one real digest rule candidate as its item).
const PASS = JSON.parse(
  fs.readFileSync(
    new URL('./fixtures/retro/passes/gate-friction.json', import.meta.url),
    'utf8'
  )
);
const [ITEM] = PASS.items;
const FILE = '.dev-team/retro/proposals/gate-friction.json';

/** Writes `content` (an object or raw text) to `rel` inside `dir`. */
function write(dir, rel, content) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  fs.writeFileSync(path.join(dir, rel), text);
}

describe('retro-validate.sh pass', () => {
  test('a valid pass exits 0 with its category and item count', () => {
    const dir = repo();
    write(dir, FILE, PASS);
    const { code, out } = run(dir, ['pass', FILE]);
    assert.equal(code, 0);
    assert.match(out, /^pass valid: gate-friction, 1 items$/m);
  });

  test('a schema error exits 1 with an ::error annotation per issue', () => {
    const dir = repo();
    write(dir, FILE, { ...PASS, items: [{ ...ITEM, category: 'handoff' }] });
    const { code, err } = run(dir, ['pass', FILE]);
    assert.equal(code, 1);
    assert.match(
      err,
      /^::error file=.*gate-friction\.json::items\.0\.category: item category must be gate-friction$/m
    );
  });

  test('a file that is not JSON exits 1 with an annotation', () => {
    const dir = repo();
    write(dir, FILE, '{ not json');
    const { code, err } = run(dir, ['pass', FILE]);
    assert.equal(code, 1);
    assert.match(err, /^::error file=.*gate-friction\.json::.*JSON/m);
  });

  test('a file git does not ignore exits 3 and names .gitignore', () => {
    const dir = repo();
    write(dir, FILE, PASS);
    const { code, err } = run(dir, ['pass', FILE], '1');
    assert.equal(code, 3);
    assert.match(err, /\.gitignore/);
  });

  test('a symlinked folder or file under .dev-team exits 3', () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, 'docs'));
    write(dir, 'docs/gate-friction.json', PASS);
    fs.symlinkSync(path.join(dir, 'docs'), path.join(dir, '.dev-team/linked'));
    fs.symlinkSync(
      path.join(dir, 'docs/gate-friction.json'),
      path.join(dir, FILE)
    );
    for (const file of ['.dev-team/linked/gate-friction.json', FILE]) {
      const { code, err } = run(dir, ['pass', file]);
      assert.equal(code, 3, file);
      assert.match(err, /symlink/);
    }
  });

  test('outside a git repository the pass is still checked', () => {
    const dir = repo();
    write(dir, FILE, PASS);
    assert.equal(run(dir, ['pass', FILE], '128').code, 0);
  });

  test('no arguments, or an unknown subcommand, exit 2 with the usage', () => {
    for (const args of [[], ['check', FILE], ['pass']]) {
      const { code, err } = run(repo(), args);
      assert.equal(code, 2, args.join(' '));
      assert.match(err, /Usage: retro-validate pass <file>/);
    }
  });
});
