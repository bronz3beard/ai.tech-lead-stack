import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { HARD_FILES, SOFT_FILES } from '../rules.mjs';

/** A git ref git cannot read as an option and a shell cannot read as anything but a word. */
export const REF = /^(?!-)[\w./-]+$/;

/**
 * Plan file + local git → plannedVsActual (retro plan R2b). Planned = backticked tokens that are repo-relative
 * paths with an extension (no leading / or -, no .. segment, no scheme). Only counts and unplanned paths leave here.
 */
export async function plan(planPath, { changedFrom } = {}) {
  const text = await readFile(planPath, 'utf8');
  const runId = path.basename(planPath, '.md');
  if (changedFrom === undefined) return { runId, absent: [{ field: 'plannedVsActual', reason: 'needs --changed-from' }] };
  if (typeof changedFrom !== 'string' || !REF.test(changedFrom)) throw new TypeError(`unsafe git ref: ${JSON.stringify(changedFrom)}`);
  const isPath = (t) => /^[^/\-:][^:]*\.\w+$/.test(t) && !t.split('/').includes('..');
  const planned = new Set([...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]).filter(isPath));
  // Tracked changes since the ref plus untracked files (agents here leave work uncommitted); -z: names unquoted.
  const git = (args) => promisify(execFile)('git', args).then(({ stdout }) => stdout.split('\0').filter(Boolean));
  let changed;
  try {
    changed = [...await git(['diff', '--name-only', '-z', changedFrom, '--']), ...await git(['ls-files', '-z', '--others', '--exclude-standard'])];
  } catch (error) {
    const why = error.stderr?.trim().split('\n')[0] || error.code;
    throw Object.assign(new Error(`git diff --name-only ${changedFrom} failed: ${why}`), { code: 'GIT_DIFF_FAILED' });
  }
  const unplanned = changed.filter((f) => !planned.has(f));
  const caps = { overSoft: changed.length > SOFT_FILES, overHard: changed.length > HARD_FILES };
  return { runId, plannedVsActual: { planFile: path.basename(planPath), planned: planned.size, changed: changed.length, unplanned, ...caps } };
}
