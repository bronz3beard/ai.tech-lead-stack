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
  run('validate', '--file', file, '--today', today, '--base-file', seedFile);

describe('control-ladder.sh validate', () => {
  test('the committed ladder exits 0 with the summary line', () => {
    // The owner activates rungs over time, so the counts come from the file.
    const count = (status) =>
      seed.rungs.filter((r) => r.status === status).length;
    const { code, out } = validate(seedFile);
    assert.equal(code, 0);
    assert.ok(
      out.includes(
        `control ladder valid: ${seed.rungs.length} rungs (${count('active')} active, ${count('proposed')} proposed, ${count('retired')} retired)`
      ),
      out
    );
  });

  test('a schema error exits 1 with an ::error annotation per issue', () => {
    const { code, err } = validate(
      write('schema.json', { ...seed, version: 2 })
    );
    assert.equal(code, 1);
    assert.match(err, /^::error file=\.ai\/control-ladder\.json::version: /m);
  });

  test('a file that is not JSON exits 2 with a plain message', () => {
    const { code, err } = validate(write('broken.json', '{ nope'));
    assert.equal(code, 2);
    assert.match(err, /^\S*broken\.json is not valid JSON/);
  });

  test('a removed rung exits 1 with an ::error annotation', () => {
    const removed = { ...seed, rungs: seed.rungs.slice(1) };
    const { code, err } = validate(write('removed.json', removed));
    assert.equal(code, 1);
    assert.match(err, /^::error file=.*::rung CL-CAPABILITY was removed/m);
  });

  test('deleting a file the baseline has exits 1 (C7)', () => {
    const { code, err } = validate(path.join(dir, 'absent.json'));
    assert.equal(code, 1);
    assert.match(err, /^::error file=.*absent\.json is missing/m);
  });

  test('each transition is listed with who made it', () => {
    const [first, ...others] = seed.rungs;
    const approval = { approvedBy: 'owner', approvedAt: '2026-12-13' };
    const rungs = [{ ...first, status: 'active', ...approval }, ...others];
    const { code, out } = validate(write('active.json', { ...seed, rungs }));
    assert.equal(code, 0);
    assert.match(out, /^CL-CAPABILITY proposed→active by owner$/m);
  });

  test('C8: only an owner may change a status; anyone may run without it', () => {
    const owners = write(
      'CODEOWNERS',
      '/.ai/control-ladder.json @bronz3beard\n'
    );
    const [first, ...others] = seed.rungs;
    const approval = { approvedBy: 'owner', approvedAt: '2026-12-13' };
    const rungs = [{ ...first, status: 'active', ...approval }, ...others];
    const active = write('c8.json', { ...seed, rungs });
    const by = (author) =>
      run(
        'validate',
        '--file',
        active,
        '--base-file',
        seedFile,
        '--pr-author',
        author,
        '--codeowners',
        owners
      );
    const agent = by('some-agent[bot]');
    assert.equal(agent.code, 1);
    assert.match(
      agent.err,
      /^::error file=.*::rung CL-CAPABILITY proposed→active needs a pull request by an owner/m
    );
    assert.doesNotMatch(agent.out, /valid/);
    const owner = by('bronz3beard');
    assert.equal(owner.code, 0);
    assert.match(
      owner.out,
      /^author check: passed for bronz3beard \(owners: bronz3beard\)$/m
    );
    assert.match(
      validate(seedFile).out,
      /^author check: not run \(no --pr-author\)$/m
    );
  });

  test('C8 inputs that cannot be trusted exit 2', () => {
    const glob = write('CODEOWNERS-glob', '* @bronz3beard\n');
    const base = ['validate', '--file', seedFile, '--base-file', seedFile];
    const empty = run(...base, '--pr-author', '');
    assert.equal(empty.code, 2);
    assert.match(empty.err, /--pr-author is empty/);
    const unclear = run(...base, '--pr-author', 'x', '--codeowners', glob);
    assert.equal(unclear.code, 2);
    assert.match(
      unclear.err,
      /no owners on a \/\.ai\/control-ladder\.json line/
    );
  });

  test('both or neither baseline flag, or an unreadable baseline, exits 2', () => {
    const both = ['--base-file', seedFile, '--base-ref', 'HEAD'];
    for (const flags of [[], both]) {
      const { code, err } = run('validate', '--file', seedFile, ...flags);
      assert.equal(code, 2);
      assert.match(err, /give one of --base-ref or --base-file/);
    }
    const absent = path.join(dir, 'absent.json');
    const bad = run('validate', '--file', seedFile, '--base-file', absent);
    assert.equal(bad.code, 2);
    assert.match(bad.err, /^baseline: ENOENT/);
  });

  test('a baseline ref that is not here exits 2, never a skip (real git)', () => {
    const ref = 'refs/heads/no-such-ref-ladder';
    const { code, out, err } = run('validate', '--base-ref', ref);
    assert.equal(code, 2);
    assert.match(err, /no-such-ref-ladder.*fetch-depth/s);
    assert.doesNotMatch(out, /valid/);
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
