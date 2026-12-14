import { describe, it } from 'node:test';
import assert from 'node:assert';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'retro-digest.mjs');
const PLAN = path.join(HERE, 'fixtures', 'retro', 'plans', 'sample-plan.md');

/** CLI run (PATH + temp HOME only) with a fake git first on PATH: logs args, prints one unplanned file; ref "bad" fails. */
const run = async (args) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-git-'));
  await writeFile(path.join(dir, 'git'), `#!/bin/sh\necho "$@" >> "${dir}/args"\n[ "$4" = bad ] && { echo "fatal: bad revision" >&2; exit 128; }
[ "$1" = diff ] && printf 'src/extra.mjs\\0'\nexit 0\n`);
  await chmod(path.join(dir, 'git'), 0o755);
  const r = await new Promise((resolve) => execFile(process.execPath, [SCRIPT, '--kind', 'plan', '--run', PLAN, ...args],
    { env: { PATH: `${dir}${path.delimiter}${process.env.PATH}`, HOME: dir } },
    (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
  return { ...r, gitArgs: await readFile(path.join(dir, 'args'), 'utf8').catch(() => null) };
};

describe('retro-digest --kind plan', () => {
  it('--changed-from reaches git; plannedVsActual and plan.overrun reach the digest', async () => {
    const r = await run(['--changed-from', 'main']);
    assert.strictEqual(r.code, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    assert.deepStrictEqual([d.runKind, d.plannedVsActual.unplanned, d.candidates.map((c) => c.ruleId)], ['plan', ['src/extra.mjs'], ['plan.overrun']]);
    assert.match(r.gitArgs, /^diff --name-only -z main --$/m);
  });
  it('without --changed-from: exit 0, plannedVsActual reported absent', async () => {
    const r = await run([]);
    assert.strictEqual(r.code, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout).absent[0], { field: 'plannedVsActual', reason: 'needs --changed-from' });
  });
  it('a ref git rejects: exit 40 with git\'s own message', async () => {
    const r = await run(['--changed-from', 'bad']);
    assert.deepStrictEqual([r.code, r.stderr.trim()], [40, 'retro-digest: git diff --name-only bad failed: fatal: bad revision']);
  });
  it('a ref that could be an option or shell text, or --changed-from on another kind: exit 2 before git', async () => {
    const cases = [[['--changed-from', '-x'], /argument is ambiguous/], [['--changed-from=-x'], /must be a git ref/],
      [['--changed-from', 'a;b'], /must be a git ref/], [['--changed-from', 'main', '--kind', 'loop-out'], /applies to --kind plan only/]];
    for (const [args, message] of cases) {
      const r = await run(args);
      assert.deepStrictEqual([r.code, r.gitArgs], [2, null], `${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stderr, message, args.join(' '));
    }
  });
});
