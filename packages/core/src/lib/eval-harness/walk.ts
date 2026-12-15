/**
 * The files eval-harness reads under `--root` (plan E1h): JS/TS code and prompt
 * files, sorted, skipping build and dependency folders. Test files and
 * `package.json` manifests are listed apart, for the control joins (plan E2).
 * Other languages are only counted, for "what I could not see". Symlinks are
 * not followed. Async I/O only.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { isPromptPath } from './detect-prompts';

const SKIP_DIRS = new Set(
  [
    'node_modules .git dist build .next coverage out .turbo',
    '.venv venv __pycache__ target vendor .gradle .dart_tool _build Pods',
  ]
    .join(' ')
    .split(' ')
);
const CODE = new Set('.ts .tsx .mts .cts .js .mjs .cjs'.split(' '));
const OTHER = new Set('.py .go .rb .java .kt .rs .cs .php .swift'.split(' '));
const isTest = (rel: string) =>
  rel.split('/').includes('__tests__') || /\.(test|spec)\.[^/]+$/.test(rel);

export async function walk(root: string): Promise<{
  code: string[];
  tests: string[];
  manifests: string[];
  prompts: string[];
  notScanned: { extension: string; count: number }[];
}> {
  const code: string[] = [];
  const tests: string[] = [];
  const manifests: string[] = [];
  const prompts: string[] = [];
  const other = new Map<string, number>();
  const visit = async (dir: string): Promise<void> => {
    const entries = await readdir(path.join(root, dir), {
      withFileTypes: true,
    });
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) await visit(rel);
      if (!e.isFile()) continue;
      const ext = path.extname(e.name);
      if (isPromptPath(rel)) prompts.push(rel);
      else if (e.name === 'package.json') manifests.push(rel);
      else if (CODE.has(ext)) (isTest(rel) ? tests : code).push(rel);
      else if (OTHER.has(ext)) other.set(ext, (other.get(ext) ?? 0) + 1);
    }
  };
  await visit('');
  const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    code: code.sort(byCodeUnit),
    tests: tests.sort(byCodeUnit),
    manifests: manifests.sort(byCodeUnit),
    prompts: prompts.sort(byCodeUnit),
    notScanned: [...other.keys()]
      .sort(byCodeUnit)
      .map((extension) => ({ extension, count: other.get(extension)! })),
  };
}
