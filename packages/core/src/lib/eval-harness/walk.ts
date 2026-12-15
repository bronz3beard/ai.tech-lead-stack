/**
 * The files eval-harness reads under `--root` (plan E1h): JS/TS code and prompt
 * files, sorted, from the shared file list (`stack/scan.ts`, which skips build
 * and dependency folders and symlinks). Test files and `package.json`
 * manifests are listed apart, for the control joins (plan E2). Every file
 * feeds the stack discovery. Async I/O only.
 */
import path from 'node:path';

import { listFiles } from '../stack/scan';
import {
  discoverStack,
  SCANNED_EXTENSIONS,
  type StackLanguage,
} from '../stack/stack';
import { isPromptPath } from './detect-prompts';

const isTest = (rel: string) =>
  rel.split('/').includes('__tests__') || /\.(test|spec)\.[^/]+$/.test(rel);

export async function walk(root: string): Promise<{
  code: string[];
  tests: string[];
  manifests: string[];
  prompts: string[];
  stack: StackLanguage[];
}> {
  const all = await listFiles(root);
  const code: string[] = [];
  const tests: string[] = [];
  const manifests: string[] = [];
  const prompts: string[] = [];
  for (const rel of all) {
    if (isPromptPath(rel)) prompts.push(rel);
    else if (path.posix.basename(rel) === 'package.json') manifests.push(rel);
    else if (SCANNED_EXTENSIONS.has(path.posix.extname(rel)))
      (isTest(rel) ? tests : code).push(rel);
  }
  return { code, tests, manifests, prompts, stack: discoverStack(all) };
}
