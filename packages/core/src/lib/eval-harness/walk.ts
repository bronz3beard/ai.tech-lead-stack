/**
 * The files eval-harness reads under `--root` (plan E1h): JS/TS code, code in
 * other languages (`unparsed`) and prompt files, sorted, from the shared file list (`stack/scan.ts`, which skips build
 * and dependency folders and symlinks). Test files and `package.json`
 * manifests are listed apart, for the control joins (plan E2). Every file
 * feeds the stack discovery. Async I/O only.
 */
import path from 'node:path';

import { repoPath } from '../findings/audit-finding-schema';
import { listFiles } from '../stack/scan';
import {
  discoverStack,
  LANGUAGES,
  OTHER_EXTENSIONS,
  PARSED_EXTENSIONS,
  type StackLanguage,
} from '../stack/stack';
import { isPromptPath } from './detect-prompts';
import { languageOf } from './language-links';
import { hasRules } from './prompt-evidence';
import { SETTINGS_FILE } from './test-settings';

/** A test by the names that most runners take by themselves. */
export const isTest = (rel: string) =>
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

/** The word in any name: `run_evals`, `chat.eval`, `runEvals`, `evaluate`. */
export const EVAL_NAME =
  /(?:^|[^A-Za-z])eval(?:s|uate|uations?)?(?![a-z])|[a-z]Eval(?:s|uate|uations?)?(?![a-z])/;
/** The word in any name of what stands in for the model: `FakeClient`,
 * `mock_llm`, `unittest.mock`. An eval that has it may ask no model. */
export const STAND_IN_NAME = /(?:\b|_)(?:fake|mock|stub)|Fake|Mock|Stub/;
/** An eval by its name or folder: `evals/run.ts`, `src/chat.eval.ts`,
 * `scripts/run-evals.py`. */
export function isEvalFile(rel: string): boolean {
  const parts = rel.replace(/\.\w+$/, '').split('/');
  const name = parts.pop()!;
  return (
    EVAL_NAME.test(name) ||
    parts.some((p) => /^_*eval(?:s|uations?)?_*$/.test(p))
  );
}
/** What `promptfoo` reads. */
const EVAL_SETTINGS = /^promptfoo.*\.(?:ya?ml|json)$/;
/** What `make`, `just`, `task`, `deno` and `nx` read. */
const TASK_FILE =
  /^(?:(?:GNU)?[Mm]akefile|\.?[Jj]ustfile|Taskfile(?:\.dist)?\.ya?ml|deno\.jsonc?|project\.json)$/;

const isUsable = (file: string) => repoPath.safeParse(file).success;

/** One line per place whose files no result can name. */
function skippedOf(files: readonly string[]): string[] {
  const places = files.map((file) => {
    const parts = file.split('/');
    const upTo = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    const place = upTo.find((p) => !isUsable(p))!;
    return place === file ? file : `${place}/`;
  });
  return [...new Set(places)].map(
    (place) =>
      `${place}: not read (a path may not start with ~ or a drive, or hold a backslash)`
  );
}

export async function walk(root: string): Promise<{
  code: string[];
  unparsed: string[];
  /** Tests in the languages of the stack table. */
  unparsedTests: string[];
  tests: string[];
  manifests: string[];
  /** Python settings that can name a module or change how tests run. */
  pythonConfigs: string[];
  prompts: string[];
  /** Evals that are not parsed: in another language, or in settings. */
  evalFiles: string[];
  /** Files with commands that a person or another program starts by a name. */
  taskFiles: string[];
  /** Settings of test runners that are not code. */
  testSettings: string[];
  /** What is not in the lists, with the reason. */
  skipped: string[];
  stack: StackLanguage[];
}> {
  const listed = await listFiles(root);
  const all = listed.filter(isUsable);
  const code: string[] = [];
  const unparsed: string[] = [];
  const unparsedTests: string[] = [];
  const tests: string[] = [];
  const manifests: string[] = [];
  const pythonConfigs: string[] = [];
  const prompts: string[] = [];
  const evalFiles: string[] = [];
  const taskFiles: string[] = [];
  const testSettings: string[] = [];
  for (const rel of all) {
    const name = path.posix.basename(rel);
    const ending = path.posix.extname(rel).toLowerCase();
    if (PYTHON_CONFIGS.has(name)) pythonConfigs.push(rel);
    if (TASK_FILE.test(name)) taskFiles.push(rel);
    if (SETTINGS_FILE.test(name)) testSettings.push(rel);
    const mayRun = UNPARSED.has(ending) || ending === '.ipynb';
    if (EVAL_SETTINGS.test(name) || (mayRun && isEvalFile(rel)))
      evalFiles.push(rel);
    if (isPromptPath(rel)) prompts.push(rel);
    else if (name === 'package.json') manifests.push(rel);
    else if (PARSED_EXTENSIONS.has(path.posix.extname(rel)))
      (isTest(rel) ? tests : code).push(rel);
    else if (UNPARSED.has(ending)) {
      if (!isTestPath(rel)) unparsed.push(rel);
      else if (languageOf(rel)) unparsedTests.push(rel);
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
    evalFiles,
    taskFiles,
    testSettings,
    skipped: skippedOf(listed.filter((file) => !isUsable(file))),
    stack: discoverStack(all),
  };
}
