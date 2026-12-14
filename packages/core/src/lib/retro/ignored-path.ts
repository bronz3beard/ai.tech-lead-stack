import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

export type RetroPathCheck = 'ok' | 'not-ignored' | 'escapes' | 'no-repo';

/**
 * May retro write or read `target` (retro plan R5b)? Only inside `<cwd>/.dev-team`, through no symlink,
 * and only where git ignores it, so a proposals file can never land in a tracked folder.
 */
export async function safeRetroPath(
  target: string,
  cwd = process.cwd()
): Promise<RetroPathCheck> {
  const base = path.resolve(cwd, '.dev-team');
  const abs = path.resolve(cwd, target);
  const rel = path.relative(base, abs);
  const up = rel === '..' || rel.startsWith(`..${path.sep}`);
  if (rel === '' || up || path.isAbsolute(rel)) return 'escapes';
  // No component from .dev-team down to the target may be a symlink; with none, the real path stays
  // inside the real .dev-team. A missing component is fine (a file about to be written).
  let current = base;
  for (const part of ['', ...rel.split(path.sep)]) {
    current = path.join(current, part);
    const stat = await lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (stat?.isSymbolicLink()) return 'escapes';
  }
  // git must ignore it: exit 0 ignored, 1 not ignored, "not a git repository" → no-repo.
  try {
    await promisify(execFile)('git', ['check-ignore', '-q', '--', abs], {
      cwd,
      env: process.env, // explicit, so a test runner's sandboxed env (PATH) reaches git
    });
    return 'ok';
  } catch (error) {
    const e = error as { code?: number; stderr?: string };
    if (e.code === 1) return 'not-ignored';
    if (/not a git repository/.test(e.stderr ?? '')) return 'no-repo';
    throw error;
  }
}
