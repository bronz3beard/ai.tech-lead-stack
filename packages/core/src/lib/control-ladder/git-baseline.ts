import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { LADDER_REPO_PATH, type Ladder } from './control-ladder-schema';
import { parseLadder } from './ladder-file';

/** Runs git with arguments (no shell) and returns stdout; rejects on a non-zero exit. */
export type RunGit = (args: string[]) => Promise<string>;

const execFileAsync = promisify(execFile);
const defaultRunGit: RunGit = async (args) =>
  (await execFileAsync('git', args)).stdout;

/** The baseline ref does not resolve to a commit (a CI checkout too shallow, or a typo). */
export class BaselineRefError extends Error {}

/** A baseline: the commit `ref` resolved to, and the ladder there (null when absent). */
export type Baseline = { commit: string; ladder: Ladder | null };

/** The only module in control-ladder allowed to start a process. */
export async function readBaseline({
  ref,
  runGit = defaultRunGit,
}: {
  ref: string;
  runGit?: RunGit;
}): Promise<Baseline> {
  let commit: string;
  try {
    commit = (
      await runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
    ).trim();
  } catch {
    throw new BaselineRefError(
      `baseline ref "${ref}" is not a commit here; in CI fetch it (for example fetch-depth: 2)`
    );
  }
  const spec = `${ref}:${LADDER_REPO_PATH}`;
  // Empty output means the file is absent; any git failure propagates, so a
  // broken lookup is never mistaken for "no ladder at the baseline".
  const entry = await runGit(['ls-tree', commit, '--', LADDER_REPO_PATH]);
  if (!entry.trim()) return { commit, ladder: null };
  const text = await runGit(['show', `${commit}:${LADDER_REPO_PATH}`]);
  return { commit, ladder: parseLadder({ text, origin: spec }) };
}

/** `git config user.name`; throws when it is empty or unset. */
export async function gitUserName({
  runGit = defaultRunGit,
}: { runGit?: RunGit } = {}): Promise<string> {
  const name = (await runGit(['config', 'user.name']).catch(() => '')).trim();
  if (!name) throw new Error('git config user.name is not set');
  return name;
}
