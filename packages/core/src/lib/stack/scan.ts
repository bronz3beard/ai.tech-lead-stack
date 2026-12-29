/**
 * Every file under `root`, repo-relative and sorted, skipping the build and
 * dependency folders of every ecosystem in the stack table, the toolbox's own
 * work folders (they hold copies of the code) and symlinks.
 * Shared by stack discovery and eval-harness. Async I/O only. */
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { discoverStack, type StackLanguage } from './stack';

export const SKIP_DIRS: ReadonlySet<string> = new Set(
  [
    'node_modules .git dist build .next coverage out .turbo',
    '.venv venv __pycache__ target vendor .gradle .dart_tool _build Pods obj',
    '.dev-team .loop-out .reflexion-out .tls .tmp',
  ]
    .join(' ')
    .split(' ')
);

/** True when a repo-relative path sits under a skipped folder. */
export const inSkippedDir = (file: string): boolean =>
  file
    .split('/')
    .slice(0, -1)
    .some((dir) => SKIP_DIRS.has(dir));

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** When `signal` aborts, the walk ends and gives the files found so far. */
export async function listFiles(
  root: string,
  signal?: AbortSignal
): Promise<string[]> {
  const files: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    if (signal?.aborted) return;
    const entries = await readdir(path.join(root, dir), {
      withFileTypes: true,
    });
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) await visit(rel);
      else if (e.isFile()) files.push(rel);
    }
  };
  await visit('');
  return files.sort(byCodeUnit);
}

/** The stack of the repository at `root`; `signal` as in listFiles. */
export async function scanStack(
  root: string,
  signal?: AbortSignal
): Promise<StackLanguage[]> {
  return discoverStack(await listFiles(root, signal));
}
