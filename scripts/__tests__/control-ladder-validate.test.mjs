import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const seedFile = path.join(repoRoot, '.ai/control-ladder.json');

/** Runs the wrapper with only PATH and HOME set (no model or key variables). */
function run(...args) {
  const wrapper = path.join(repoRoot, 'scripts/control-ladder.sh');
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  const r = spawnSync('bash', [wrapper, ...args], { encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const validate = (file) => run('validate', '--file', file);

describe('control-ladder.sh validate (content)', () => {
  test('the seed exits 0 with the summary line', () => {
    const { code, out } = validate(seedFile);
    assert.equal(code, 0);
    assert.match(
      out,
      /control ladder valid: 7 rungs \(0 active, 7 proposed, 0 retired\)/
    );
  });

  test('an unknown command or option exits 2 with the usage line', () => {
    for (const args of [['frobnicate'], ['validate', '--bogus']]) {
      const { code, err } = run(...args);
      assert.equal(code, 2);
      assert.match(err, /^usage: control-ladder validate/m);
    }
  });
});
