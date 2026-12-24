/**
 * The files eval-harness reads under `--root` (plan E1h): JS/TS code, code in
 * other languages (`unparsed`) and prompt files, sorted, from the shared file list (`stack/scan.ts`, which skips build
 * and dependency folders and symlinks). Test files and `package.json`
 * manifests are listed apart, for the control joins (plan E2). Every file
 * feeds the stack discovery. Async I/O only.
 */
import path from 'node:path';

import { listFiles } from '../stack/scan';
import {
  discoverStack,
  LANGUAGES,
  OTHER_EXTENSIONS,
  PARSED_EXTENSIONS,
  type StackLanguage,
} from '../stack/stack';
import { isPromptPath } from './detect-prompts';
import { hasRules } from './prompt-evidence';

const isTest = (rel: string) =>
  rel.split('/').includes('__tests__') || /\.(test|spec)\.[^/]+$/.test(rel);

const UNPARSED = new Set([
  ...LANGUAGES.filter((l) => l.coverage !== 'parsed').flatMap(
    (l) => l.extensions
  ),
  ...OTHER_EXTENSIONS,
]);
const PYTHON_CONFIGS = new Set(
  'pyproject.toml setup.cfg pytest.ini .pytest.ini pytest.toml tox.ini'.split(
    ' '
  )
);
const TEST_DIRS = new Set(['test', 'tests', 'spec', 'specs', '__tests__']);
/** `test_a.py`, `a_test.go`, `a_spec.rb`, `ATest.java`, `ATests.cs`. */
const TEST_NAME =
  /^test_|^conftest\.py$|[._-](?:test|tests|spec)\.[^.]+$|[A-Za-z0-9](?:Test|Tests|Spec)\.[^.]+$|[a-z0-9]IT\.[^.]+$/;
/** A test by the names and folders of any language: rules and hosts skip it
 * (the full parse keeps its own rule, `isTest`). */
export const isTestPath = (rel: string) => {
  const parts = rel.split('/');
  return (
    parts.slice(0, -1).some((d) => TEST_DIRS.has(d.toLowerCase())) ||
    TEST_NAME.test(parts.at(-1)!)
  );
};

export async function walk(root: string): Promise<{
  code: string[];
  unparsed: string[];
  /** Tests in the languages read by SDK rules. */
  unparsedTests: string[];
  tests: string[];
  manifests: string[];
  /** Python settings that can name a module or change how tests run. */
  pythonConfigs: string[];
  prompts: string[];
  stack: StackLanguage[];
}> {
  const all = await listFiles(root);
  const code: string[] = [];
  const unparsed: string[] = [];
  const unparsedTests: string[] = [];
  const tests: string[] = [];
  const manifests: string[] = [];
  const pythonConfigs: string[] = [];
  const prompts: string[] = [];
  for (const rel of all) {
    if (PYTHON_CONFIGS.has(path.posix.basename(rel))) pythonConfigs.push(rel);
    if (isPromptPath(rel)) prompts.push(rel);
    else if (path.posix.basename(rel) === 'package.json') manifests.push(rel);
    else if (PARSED_EXTENSIONS.has(path.posix.extname(rel)))
      (isTest(rel) ? tests : code).push(rel);
    else if (UNPARSED.has(path.posix.extname(rel).toLowerCase())) {
      if (!isTestPath(rel)) unparsed.push(rel);
      else if (hasRules(rel)) unparsedTests.push(rel);
    }
  }
  return {
    code,
    unparsed,
    unparsedTests,
    tests,
    manifests,
    pythonConfigs,
    prompts,
    stack: discoverStack(all),
  };
}
