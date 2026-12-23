import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';

/**
 * @desc Determines a safe default starting directory.
 * In Jest / CommonJS environments, __dirname is always defined.
 * In ESM environments where __dirname is undefined, falls back to process.cwd().
 * @returns An absolute directory path.
 */
function getDefaultDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  return process.cwd();
}

/**
 * @desc Resolves the absolute path to the tech-lead-stack repository root.
 *
 * Searches upward from `startDir` until a directory containing
 * `.agents/workflows` and either `.ai/skills` (a clone) or `.ai/skills.pack`
 * (the npm package), or a root `package.json` with
 * `tech-lead-stack-workspace`, is encountered.
 *
 * Supports explicit override via `TECH_LEAD_STACK_ROOT` or `REPO_ROOT` env vars.
 *
 * @param startDir - The starting directory to resolve from (defaults to caller directory or process.cwd()).
 * @returns The resolved absolute path to the repository root.
 * @example
 * ```ts
 * const root = findRepoRoot();
 * ```
 */
export function findRepoRoot(startDir?: string): string {
  if (
    process.env.TECH_LEAD_STACK_ROOT &&
    fs.existsSync(process.env.TECH_LEAD_STACK_ROOT)
  ) {
    return path.resolve(process.env.TECH_LEAD_STACK_ROOT);
  }
  if (process.env.REPO_ROOT && fs.existsSync(process.env.REPO_ROOT)) {
    return path.resolve(process.env.REPO_ROOT);
  }

  const baseDir = startDir ? path.resolve(startDir) : getDefaultDir();

  // Then the working directory and its parents: a production Next build
  // compiles __dirname to a "/ROOT/..." placeholder that does not exist, and
  // runs the app from apps/dashboard, below the root.
  return (
    searchUp(baseDir) ??
    searchUp(process.cwd()) ??
    // Fallback relative traversal if not matched
    path.resolve(baseDir, '../../..')
  );
}

/**
 * The toolbox folder whose .env holds settings: `TECH_LEAD_STACK_ROOT` when it
 * is the full path of a folder, else the nearest root at or above `moduleDir`
 * (the calling module's own folder) and below any `node_modules`, else null;
 * `ignored` says why a set TECH_LEAD_STACK_ROOT was not used. Never the
 * working directory and never `REPO_ROOT`: an editor starts the toolbox inside
 * the user's project, and a project linked by install.sh looks like a toolbox
 * folder. Async: the MCP server runs it at start.
 */
export async function findToolboxRoot(
  moduleDir: string
): Promise<{ root: string | null; ignored?: string }> {
  const named = process.env.TECH_LEAD_STACK_ROOT;
  const there = (p: string) =>
    fsp.access(p).then(
      () => true,
      () => false
    );
  // Why TECH_LEAD_STACK_ROOT cannot be used. A relative path is never
  // resolved: against the working directory it would name the user's project.
  let ignored: string | undefined;
  if (named && !path.isAbsolute(named)) ignored = 'it is not a full path';
  else if (named) {
    const found = await fsp.stat(named).catch(() => null);
    if (found?.isDirectory()) return { root: path.resolve(named) };
    ignored = found ? 'it is a file, not a folder' : 'no folder is there';
  }
  for (let dir = path.resolve(moduleDir); ; dir = path.dirname(dir)) {
    // Installed as a package: what is above node_modules is the project.
    if (dir === path.parse(dir).root || path.basename(dir) === 'node_modules')
      return { root: null, ignored };
    const [skills, pack, workflows] = await Promise.all([
      there(path.join(dir, '.ai', 'skills')),
      there(path.join(dir, '.ai', 'skills.pack')),
      there(path.join(dir, '.agents', 'workflows')),
    ]);
    if ((skills || pack) && workflows) return { root: dir, ignored };
    const name = await fsp
      .readFile(path.join(dir, 'package.json'), 'utf-8')
      .then((text) => JSON.parse(text).name)
      .catch(() => undefined);
    if (name === WORKSPACE) return { root: dir, ignored };
  }
}

const WORKSPACE = 'tech-lead-stack-workspace';

/** The nearest directory at or above `start` that is the repository root. */
function searchUp(start: string): string | null {
  let curr = start;

  while (curr !== path.parse(curr).root) {
    // A clone holds the skill sources; the npm package holds only the pack.
    const hasSkills =
      fs.existsSync(path.join(curr, '.ai', 'skills')) ||
      fs.existsSync(path.join(curr, '.ai', 'skills.pack'));
    const hasWorkflows = fs.existsSync(path.join(curr, '.agents', 'workflows'));
    if (hasSkills && hasWorkflows) {
      return curr;
    }

    const pkgPath = path.join(curr, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        if (pkg.name === WORKSPACE) {
          return curr;
        }
      } catch {
        // Continue searching up
      }
    }

    curr = path.dirname(curr);
  }
  return null;
}
