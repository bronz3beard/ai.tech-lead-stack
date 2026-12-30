import test, { after, before, describe } from 'node:test';
import assert from 'node:assert';
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

test('enforce-hooks.mjs blocks build on an unapproved plan', (t) => {
  const script = path.join(process.cwd(), 'scripts/enforce-hooks.mjs');

  let failed = false;
  try {
    execFileSync('node', [script], {
      stdio: 'pipe',
      env: {
        ...process.env,
        HOOK_PHASE: 'build',
        SKILL_CONTEXT: 'build',
        MOCK_UNAPPROVED_SPEC: 'true',
      },
    });
  } catch (err) {
    failed = true;
    assert.match(
      err.stderr.toString(),
      /\[HOOK BLOCKED\] Cannot build: the plan is not human-approved/
    );
  }

  assert.strictEqual(failed, true);
});

// The real script with real guard files in a sandbox. A fake `git` first on
// PATH prints the "staged" list, so nothing is ever staged for real, and HOME
// is the sandbox's, so no real knowledge item (KI) is read. HOOK_PHASE is
// unset unless a test sets it: the default `commit` = pre-commit.
describe(
  'enforce-hooks.mjs in a sandbox',
  { skip: process.platform === 'win32' && 'the fake git is a sh script' },
  () => {
    const script = path.join(process.cwd(), 'scripts/enforce-hooks.mjs');
    let dir;

    before(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enforce-hooks-'));
      fs.mkdirSync(path.join(dir, '.ai', 'hooks'), { recursive: true });
      for (const guard of ['protected-paths']) {
        fs.copyFileSync(
          path.join(process.cwd(), `.ai/hooks/${guard}.json`),
          path.join(dir, `.ai/hooks/${guard}.json`)
        );
      }
      fs.mkdirSync(path.join(dir, 'home'));
      fs.mkdirSync(path.join(dir, 'bin'));
      // Records its arguments, fails on FAKE_GIT_FAIL, else prints the list.
      const fakeGit = [
        '#!/bin/sh',
        'printf "%s\\n" "$*" > "$FAKE_STAGED.args"',
        '[ -z "$FAKE_GIT_FAIL" ] || { echo "fatal: bad revision" >&2; exit 128; }',
        'cat "$FAKE_STAGED"',
      ];
      const gitPath = path.join(dir, 'bin', 'git');
      fs.writeFileSync(gitPath, `${fakeGit.join('\n')}\n`, { mode: 0o755 });
    });
    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const run = ({ staged, id, extraEnv = {}, cwd = dir }) => {
      const list = path.join(dir, `staged-${id}.txt`);
      fs.writeFileSync(list, staged.map((f) => `${f}\n`).join(''));
      const home = path.join(dir, 'home');
      const env = { ...process.env, FAKE_STAGED: list, HOME: home };
      for (const k of ['HOOK_PHASE', 'HOOK_DIFF_BASE', 'GITHUB_STEP_SUMMARY']) {
        delete env[k];
      }
      Object.assign(env, extraEnv);
      env.PATH = `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`;
      return spawnSync('node', [script], { cwd, env, encoding: 'utf8' });
    };

    const cases = [
      [['src/auth/login.ts'], 1],
      [['auth/session.ts'], 1], // `**/` also matches zero directories
      [['packages/payments/charge.ts'], 1],
      [['infra/main.tf'], 1],
      [['README.md', 'src/auth/token.ts'], 1], // one protected file is enough
      [['src/authz/policy.ts'], 0], // near-miss name
      [['docs/infra/notes.md'], 0], // `infra/**` is root-anchored
      [[], 0], // nothing staged
    ];
    for (const [id, [staged, code]] of cases.entries()) {
      test(`${code ? 'blocks' : 'passes'} staged [${staged.join(', ')}]`, () => {
        const res = run({ staged, id });
        assert.strictEqual(res.status, code, res.stderr);
        if (code) assert.match(res.stderr, /\(Guard: protected-paths\)/);
        else assert.match(res.stdout, /All ownership gates passed/);
      });
    }

    test('a guard with the action warn prints its message and passes', () => {
      const guard = path.join(dir, '.ai/hooks/notes.json');
      fs.writeFileSync(
        guard,
        JSON.stringify({
          id: 'notes',
          condition: { diffContains: ['notes/**'] },
          action: 'warn',
          message: 'Notes are public.',
        })
      );
      try {
        const res = run({ staged: ['notes/a.md'], id: 'warn' });
        assert.strictEqual(res.status, 0, res.stderr);
        assert.match(
          res.stderr,
          /^\[HOOK WARNING\] Notes are public\. \(Guard: notes\)$/m
        );
        const other = run({ staged: ['README.md'], id: 'warn-none' });
        assert.doesNotMatch(other.stderr, /HOOK WARNING/);
      } finally {
        fs.rmSync(guard);
      }
    });

    test('a guard file that cannot be read fails, and is named', () => {
      const guard = path.join(dir, '.ai/hooks/broken.json');
      fs.writeFileSync(guard, '{ "id":');
      try {
        const res = run({ staged: [], id: 'broken' });
        assert.strictEqual(res.status, 1, res.stdout);
        assert.match(res.stderr, /broken\.json/);
      } finally {
        fs.rmSync(guard);
      }
    });

    test('a project without .ai/hooks passes', () => {
      const cwd = path.join(dir, 'home');
      const res = run({ staged: ['src/auth/login.ts'], id: 'no-hooks', cwd });
      assert.strictEqual(res.status, 0, res.stderr);
    });

    test('a .ai/hooks link to a folder that is gone fails', () => {
      const cwd = path.join(dir, 'linked');
      fs.mkdirSync(path.join(cwd, '.ai'), { recursive: true });
      fs.symlinkSync(path.join(dir, 'gone'), path.join(cwd, '.ai/hooks'));
      const res = run({ staged: [], id: 'gone', cwd });
      assert.strictEqual(res.status, 1, res.stdout);
      assert.match(res.stderr, /\.ai\/hooks/);
    });

    // Pull request mode (ci.yml): HOOK_DIFF_BASE lists the PR's changes and
    // protected paths are flagged for the reviewer instead of blocking.
    const PR = { HOOK_DIFF_BASE: 'HEAD^1' };

    test('PR mode flags a protected path without blocking', () => {
      const summary = path.join(dir, 'summary-flag.md');
      const res = run({
        staged: ['README.md', 'src/auth/login.ts'],
        id: 'pr-flag',
        extraEnv: { ...PR, GITHUB_STEP_SUMMARY: summary },
      });
      assert.strictEqual(res.status, 0, res.stderr);
      const args = fs.readFileSync(path.join(dir, 'staged-pr-flag.txt.args'));
      assert.strictEqual(
        args.toString().trim(),
        'diff --name-only HEAD^1...HEAD'
      );
      assert.match(
        res.stdout,
        /^::warning file=src\/auth\/login\.ts,title=Protected path::.*\(Guard: protected-paths\)$/m
      );
      assert.doesNotMatch(res.stdout, /file=README\.md/);
      assert.match(
        fs.readFileSync(summary, 'utf8'),
        /^- `src\/auth\/login\.ts`$/m
      );
    });

    test('PR mode flags nothing for unprotected paths', () => {
      const summary = path.join(dir, 'summary-none.md');
      const res = run({
        staged: ['src/authz/policy.ts'],
        id: 'pr-none',
        extraEnv: { ...PR, GITHUB_STEP_SUMMARY: summary },
      });
      assert.strictEqual(res.status, 0, res.stderr);
      assert.doesNotMatch(res.stdout, /::warning/);
      assert.strictEqual(fs.existsSync(summary), false);
    });

    test('PR mode fails when the diff cannot be read', () => {
      const res = run({
        staged: ['src/auth/login.ts'],
        id: 'pr-fail',
        extraEnv: { ...PR, FAKE_GIT_FAIL: '1' },
      });
      assert.strictEqual(res.status, 1);
      assert.match(res.stderr, /HEAD\^1\.\.\.HEAD/);
    });

    test('PR mode rejects a base that looks like an option', () => {
      const res = run({
        staged: [],
        id: 'pr-opt',
        extraEnv: { HOOK_DIFF_BASE: '--output=x' },
      });
      assert.strictEqual(res.status, 1);
      assert.match(res.stderr, /HOOK_DIFF_BASE/);
    });
  }
);
