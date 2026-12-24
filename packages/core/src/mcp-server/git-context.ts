import { execFile } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';

export interface GitContext {
  gitBranch?: string;
  prNumber?: number;
}

/** PR number from CI only (GitHub Actions `refs/pull/<n>/merge`, or an explicit PR_NUMBER); no network calls. */
export function prNumberFromEnv(env: NodeJS.ProcessEnv): number | undefined {
  const fromRef = env.GITHUB_REF?.match(/^refs\/pull\/(\d+)\//)?.[1];
  const raw = fromRef ?? env.PR_NUMBER;
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * The repository the agent works in: the one folder the editor names (MCP
 * roots). With several it is unknown: there is no telling which one.
 *
 * With no folder named, it is `startFolder`, the folder the server was
 * started in. A gateway may start the toolbox in the editor's workspace
 * without forwarding roots; without this, every event behind it would lose
 * its branch. Git finds no branch when that folder is not a repo (an app that
 * starts servers in a non-repo folder), so it never invents one.
 */
export function agentRepoRoot(
  roots: string[],
  startFolder?: string
): string | undefined {
  if (roots.length === 1) return roots[0];
  if (roots.length === 0) return startFolder;
  return undefined;
}

const execGit = async (args: string[], cwd: string): Promise<string> =>
  (await promisify(execFile)('git', args, { cwd, timeout: 2000 })).stdout;

/**
 * Branch and PR of the agent's checkout, read for every event so a branch
 * switch shows at once. Empty when the repo is unknown: no value beats a
 * wrong one. Any failure yields no branch; telemetry never blocks on it.
 */
export async function resolveGitContext(input: {
  env: NodeJS.ProcessEnv;
  root: string | undefined;
  exec?: (args: string[], cwd: string) => Promise<string>;
}): Promise<GitContext> {
  if (!input.root) return { gitBranch: undefined, prNumber: undefined };
  const exec = input.exec ?? execGit;

  let gitBranch: string | undefined;
  try {
    // Empty on a detached HEAD; names an unborn branch too.
    const branch = (
      await exec(['branch', '--show-current'], input.root)
    ).trim();
    gitBranch = branch || undefined;
  } catch {
    gitBranch = undefined;
  }

  return { gitBranch, prNumber: prNumberFromEnv(input.env) };
}

/**
 * The name of the repository `folder` is in, for a project with no package.json.
 * A linked worktree gives its main repository's name. Undefined outside git: a
 * plain folder may be the user's home, whose name is theirs.
 */
export async function repoName(
  folder: string,
  exec: typeof execGit = execGit
): Promise<string | undefined> {
  try {
    const gitDir = (
      await exec(
        ['rev-parse', '--path-format=absolute', '--git-common-dir'],
        folder
      )
    ).trim();
    return path.basename(gitDir) === '.git'
      ? path.basename(path.dirname(gitDir))
      : undefined;
  } catch {
    return undefined;
  }
}
