import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const seedFile = path.join(repoRoot, '.ai/control-ladder.json');
const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-cli-'));

/** Writes `content` (a ladder object or raw text) to a temp file; returns its path. */
function write(name, content) {
  const file = path.join(dir, name);
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  fs.writeFileSync(file, text);
  return file;
}

/** Runs the wrapper with only PATH and HOME set (no model or key variables). */
function run(...args) {
  const wrapper = path.join(repoRoot, 'scripts/control-ladder.sh');
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  const r = spawnSync('bash', [wrapper, ...args], { encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const validate = (file, today = '2026-12-13') =>
  run('validate', '--file', file, '--today', today);

describe('control-ladder.sh validate (content)', () => {
  test('the seed exits 0 with the summary line', () => {
    const { code, out } = validate(seedFile);
    assert.equal(code, 0);
    assert.match(
      out,
      /control ladder valid: 7 rungs \(0 active, 7 proposed, 0 retired\)/
    );
  });

  test('a schema error exits 1 with an ::error annotation per issue', () => {
    const { code, err } = validate(
      write('schema.json', { ...seed, version: 2 })
    );
    assert.equal(code, 1);
    assert.match(err, /^::error file=\.ai\/control-ladder\.json::version: /m);
  });

  test('a file that is missing or not JSON exits 2 with a plain message', () => {
    const missing = validate(path.join(dir, 'absent.json'));
    assert.equal(missing.code, 2);
    assert.match(missing.err, /^ENOENT: .*absent\.json/);
    const broken = validate(write('broken.json', '{ nope'));
    assert.equal(broken.code, 2);
    assert.match(broken.err, /^\S*broken\.json is not valid JSON/);
  });

  test('an overdue review warns and still exits 0', () => {
    const { code, out } = validate(seedFile, '2027-03-13');
    assert.equal(code, 0);
    assert.match(
      out,
      /::warning file=\.ai\/control-ladder\.json::.*overdue since 2027-03-12/
    );
  });

  test('an unknown command or option exits 2 with the usage line', () => {
    const badDate = ['validate', '--file', seedFile, '--today', '2027-02-30'];
    for (const args of [['frobnicate'], ['validate', '--bogus'], badDate]) {
      const { code, err } = run(...args);
      assert.equal(code, 2);
      assert.match(err, /^usage: control-ladder validate/m);
    }
  });
});
