import { describe, it } from 'node:test';
import assert from 'node:assert';
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan } from '../retro/adapters/plan.mjs';
import { applyRules } from '../retro/rules.mjs';

const PLAN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'retro', 'plans', 'sample-plan.md');

/** Runs `fn` with a fake git first on PATH (logs args; diff → files, ls-files → untracked; ref "bad" fails). */
const withGit = async ({ files = [], untracked = [], fn }) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-git-'));
  await writeFile(path.join(dir, 'files'), files.map((f) => `${f}\0`).join(''));
  await writeFile(path.join(dir, 'untracked'), untracked.map((f) => `${f}\0`).join(''));
  await writeFile(path.join(dir, 'git'), `#!/bin/sh\necho "$@" >> "${dir}/args"\n[ "$4" = bad ] && { echo "fatal: bad revision" >&2; exit 128; }
[ "$1" = diff ] && cat "${dir}/files" || cat "${dir}/untracked"\n`);
  await chmod(path.join(dir, 'git'), 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
  try {
    const out = await fn().catch((error) => ({ error }));
    return { out, gitArgs: await readFile(path.join(dir, 'args'), 'utf8').catch(() => null) };
  } finally {
    process.env.PATH = oldPath;
  }
};
const pvaAt = async (n) => (await withGit({ files: Array.from({ length: n }, (_, i) => `src/gen-${i}.mjs`), fn: () => plan(PLAN, { changedFrom: 'main' }) })).out.plannedVsActual;

describe('plan adapter (planned vs actual)', () => {
  it('counts planned and changed (tracked + untracked) files, lists unplanned ones, copies no plan prose', async () => {
    const { out, gitArgs } = await withGit({ files: ['src/a.mjs', 'src/extra.mjs'], untracked: ['src/b.mjs', 'docs/my notes.md', 'src/new.mjs'], fn: () => plan(PLAN, { changedFrom: 'main' }) });
    assert.strictEqual(gitArgs, 'diff --name-only -z main --\nls-files -z --others --exclude-standard\n');
    assert.deepStrictEqual(out, { runId: 'sample-plan', plannedVsActual: { planFile: 'sample-plan.md', planned: 4, changed: 5, unplanned: ['src/extra.mjs', 'src/new.mjs'], overSoft: false, overHard: false } });
    assert.deepStrictEqual(applyRules(out).candidates.map((c) => [c.ruleId, c.evidence]), [['plan.overrun', [{ digestKey: 'plannedVsActual' }]]]);
    assert.ok(!JSON.stringify(out).includes('SENTINEL'));
  });
  it('plan.overrun stays quiet when only planned files changed', async () => {
    const { out } = await withGit({ files: ['src/a.mjs', 'README.md'], fn: () => plan(PLAN, { changedFrom: 'v1.2/x' }) });
    assert.deepStrictEqual(applyRules(out).candidates, []);
  });
  it('soft cap over 24 changed files, hard cap over 45 (planning-expert.md)', async () => {
    const caps = [];
    for (const n of [24, 25, 45, 46]) caps.push(await pvaAt(n).then((p) => [p.overSoft, p.overHard]));
    assert.deepStrictEqual(caps, [[false, false], [true, false], [true, false], [true, true]]);
  });
  it('without changedFrom: plannedVsActual is absent and git is never run', async () => {
    const { out, gitArgs } = await withGit({ fn: () => plan(PLAN) });
    assert.deepStrictEqual([out, gitArgs], [{ runId: 'sample-plan', absent: [{ field: 'plannedVsActual', reason: 'needs --changed-from' }] }, null]);
  });
  it('refuses a ref git could read as an option, and reports git failures with git\'s message', async () => {
    for (const changedFrom of ['--output=x', 123, null]) assert.deepStrictEqual(await withGit({ fn: () => plan(PLAN, { changedFrom }) }).then((u) => [u.out.error?.name, u.gitArgs]), ['TypeError', null], String(changedFrom));
    const { out } = await withGit({ fn: () => plan(PLAN, { changedFrom: 'bad' }) });
    assert.deepStrictEqual([out.error.code, out.error.message], ['GIT_DIFF_FAILED', 'git diff --name-only bad failed: fatal: bad revision']);
  });
});
