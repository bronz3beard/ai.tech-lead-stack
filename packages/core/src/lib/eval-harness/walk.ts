/**
 * The files eval-harness reads under `--root` (plan E1h): JS/TS code and prompt
 * files, sorted, skipping build and dependency folders. Test files and
 * `package.json` manifests are listed apart, for the control joins (plan E2).
 * Every file feeds the stack discovery (`stack.ts`). Symlinks are
 * not followed. Async I/O only.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { isPromptPath } from './detect-prompts';
import type { StackLanguage } from './inventory-schema';
import { discoverStack, SCANNED_EXTENSIONS } from '../stack/stack';

const SKIP_DIRS = new Set(
  [
    'node_modules .git dist build .next coverage out .turbo',
    '.venv venv __pycache__ target vendor .gradle .dart_tool _build Pods',
  ]
    .join(' ')
    .split(' ')
);
const isTest = (rel: string) =>
  rel.split('/').includes('__tests__') || /\.(test|spec)\.[^/]+$/.test(rel);

export async function walk(root: string): Promise<{
  code: string[];
  tests: string[];
  manifests: string[];
  prompts: string[];
  stack: StackLanguage[];
}> {
  const code: string[] = [];
  const tests: string[] = [];
  const manifests: string[] = [];
  const prompts: string[] = [];
  const all: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    const entries = await readdir(path.join(root, dir), {
      withFileTypes: true,
    });
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) await visit(rel);
      if (!e.isFile()) continue;
      all.push(rel);
      const ext = path.extname(e.name);
      if (isPromptPath(rel)) prompts.push(rel);
      else if (e.name === 'package.json') manifests.push(rel);
      else if (SCANNED_EXTENSIONS.has(ext))
        (isTest(rel) ? tests : code).push(rel);
    }
  };
  await visit('');
  const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    code: code.sort(byCodeUnit),
    tests: tests.sort(byCodeUnit),
    manifests: manifests.sort(byCodeUnit),
    prompts: prompts.sort(byCodeUnit),
    stack: discoverStack(all),
  };
}
