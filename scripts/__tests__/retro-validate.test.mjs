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

const DIGEST = '.dev-team/retro/digest.json';
const OUT = '.dev-team/retro/proposals/proposals.json';
// A script-only digest with six rule candidates of mixed classification and category.
const SCRIPT_ONLY = fs.readFileSync(
  new URL('./fixtures/retro/digests/script-only.json', import.meta.url),
  'utf8'
);
const readOut = (dir) =>
  JSON.parse(fs.readFileSync(path.join(dir, OUT), 'utf8'));

describe('retro-validate.sh assemble', () => {
  test('script-only: mechanical first, then category order; 5 kept, renumbered', () => {
    const dir = repo();
    write(dir, DIGEST, SCRIPT_ONLY);
    const { code, out } = run(dir, ['assemble', DIGEST, '-o', OUT]);
    assert.equal(code, 0);
    assert.match(out, /^proposals: 5 items \(1 dropped\)$/m);
    const file = readOut(dir);
    assert.deepEqual(
      file.items.map((i) => `${i.id} ${i.classification} ${i.category}`),
      [
        'RP-01 mechanical navigation',
        'RP-02 mechanical plan-quality',
        'RP-03 mechanical handoff',
        'RP-04 judgement navigation',
        'RP-05 judgement gate-friction',
      ]
    );
    assert.deepEqual(
      [file.mode, file.runId, file.runKind],
      ['script-only', 'r1', 'dev-team']
    );
    assert.ok(file.items.every((i) => i.source === 'rule'));
  });

  test('a digest of another schema version exits 1', () => {
    const dir = repo();
    write(dir, DIGEST, { ...JSON.parse(SCRIPT_ONLY), schemaVersion: 2 });
    const { code, err } = run(dir, ['assemble', DIGEST, '-o', OUT]);
    assert.equal(code, 1);
    assert.match(err, /schemaVersion/);
  });

  test('an -o path git does not ignore exits 3 and writes nothing', () => {
    const dir = repo();
    write(dir, DIGEST, SCRIPT_ONLY);
    const { code, err } = run(dir, ['assemble', DIGEST, '-o', OUT], '1');
    assert.equal(code, 3);
    assert.match(
      err,
      /^::error file=\.dev-team\/retro\/proposals\/proposals\.json::/m
    );
    assert.equal(fs.existsSync(path.join(dir, OUT)), false);
  });

  test('without a digest or -o, exits 2 with the usage', () => {
    for (const args of [
      ['assemble'],
      ['assemble', DIGEST],
      ['assemble', '-o', OUT],
    ]) {
      const { code, err } = run(repo(), args);
      assert.equal(code, 2, args.join(' '));
      assert.match(err, /assemble <digest\.json> \[pass…\] -o <out>/);
    }
  });

  const FULL = { ...JSON.parse(SCRIPT_ONLY), mode: 'full' };
  const NAV = '.dev-team/retro/proposals/navigation.json';
  const modelItem = {
    ...ITEM,
    ruleId: undefined, // dropped by JSON.stringify
    source: 'model',
    category: 'navigation',
    classification: 'judgement',
    rung: 'CL-HUMAN',
    verify: 'The next run opens the plan file first.',
  };
  const NAV_PASS = { ...PASS, category: 'navigation', items: [modelItem] };

  test('full: the items come from the passes, in the same fixed order', () => {
    const dir = repo();
    write(dir, DIGEST, FULL);
    write(dir, NAV, NAV_PASS);
    write(dir, FILE, PASS);
    const { code, out } = run(dir, ['assemble', DIGEST, NAV, FILE, '-o', OUT]);
    assert.equal(code, 0);
    assert.match(out, /^proposals: 2 items \(0 dropped\)$/m);
    assert.deepEqual(
      readOut(dir).items.map((i) => `${i.id} ${i.source} ${i.category}`),
      ['RP-01 rule gate-friction', 'RP-02 model navigation']
    );
  });

  test('full without passes falls back to the candidates', () => {
    const dir = repo();
    write(dir, DIGEST, FULL);
    assert.equal(run(dir, ['assemble', DIGEST, '-o', OUT]).code, 0);
    assert.equal(readOut(dir).items.length, 5);
  });

  test('script-only with a pass file exits 2', () => {
    const dir = repo();
    write(dir, DIGEST, SCRIPT_ONLY);
    write(dir, FILE, PASS);
    const { code, err } = run(dir, ['assemble', DIGEST, FILE, '-o', OUT]);
    assert.equal(code, 2);
    assert.match(err, /script-only/);
  });

  test('an invalid pass, or one from another run, exits 1 and writes nothing', () => {
    const dir = repo();
    write(dir, DIGEST, FULL);
    const args = ['assemble', DIGEST, FILE, '-o', OUT];
    write(dir, FILE, { ...PASS, category: 'handoff' });
    assert.equal(run(dir, args).code, 1);
    write(dir, FILE, { ...PASS, runId: 'r0' });
    const { code, err } = run(dir, args);
    assert.equal(code, 1);
    assert.match(err, /runId r0 is not the digest's r1/);
    assert.equal(fs.existsSync(path.join(dir, OUT)), false);
  });

  test('a digest or a pass reached through a symlink exits 3, naming it', () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, 'docs'));
    write(dir, 'docs/digest.json', FULL);
    write(dir, 'docs/pass.json', PASS);
    write(dir, DIGEST, FULL);
    fs.symlinkSync(path.join(dir, 'docs/pass.json'), path.join(dir, FILE));
    const viaPass = run(dir, ['assemble', DIGEST, FILE, '-o', OUT]);
    assert.equal(viaPass.code, 3);
    assert.match(
      viaPass.err,
      /^::error file=.*gate-friction\.json::.*symlink/m
    );
    fs.rmSync(path.join(dir, DIGEST));
    fs.symlinkSync(path.join(dir, 'docs/digest.json'), path.join(dir, DIGEST));
    const viaDigest = run(dir, ['assemble', DIGEST, '-o', OUT]);
    assert.equal(viaDigest.code, 3);
    assert.match(viaDigest.err, /^::error file=.*digest\.json::.*symlink/m);
    assert.equal(fs.existsSync(path.join(dir, OUT)), false);
  });
});
