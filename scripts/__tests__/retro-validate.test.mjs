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

/** Runs the wrapper in `cwd`. */
function run(cwd, args) {
  const r = spawnSync('bash', [wrapper, ...args], { cwd, encoding: 'utf8' });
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

  test('a schema error exits 1', () => {
    const dir = repo();
    write(dir, FILE, { ...PASS, items: [{ ...ITEM, category: 'handoff' }] });
    assert.equal(run(dir, ['pass', FILE]).code, 1);
  });

  test('no arguments, or an unknown subcommand, exit 2 with the usage', () => {
    for (const args of [[], ['check', FILE], ['pass']]) {
      const { code, err } = run(repo(), args);
      assert.equal(code, 2, args.join(' '));
      assert.match(err, /Usage: retro-validate pass <file>/);
    }
  });
});
