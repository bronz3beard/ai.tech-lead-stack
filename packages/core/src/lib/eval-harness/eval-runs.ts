/**
 * What the evals of a repository run. A script for evals is followed, as the
 * steps of a pull request are, through other scripts and `.sh` files to the
 * programs and the test runners behind it. What looks like an eval and cannot
 * be followed is a doubt: it may cover any call. Pure.
 */
import type ts from 'typescript';

import { manifestFile } from './detect-controls';
import type { Workflow } from './detect-gates';
import { filesByName, programName, resolveImport } from './import-graph';
import {
  CODE_FILE,
  type Manifest,
  programRun,
  scriptOf,
  under,
} from './package-scripts';
import { programOf } from './shell-commands';
import { namesTest, runsOf, takes } from './test-runs';

/** `eval`, `evals`, `eval:local`, `test:eval`, `eval-summary`. */
export const EVAL_KEY = /(?:^|[:-])evals?(?=[:-]|$)/;
export const JUDGE_KEY = /(?:^|[:-])(?:evals?|audit)(?=[:-]|$)/;
/** The same word in any name: `run_evals`, `chat.eval`, `runEvals`, `evaluate`. */
const EVAL_NAME =
  /(?:^|[^A-Za-z])eval(?:s|uate|uations?)?(?![a-z])|[a-z]Eval(?:s|uate|uations?)?(?![a-z])/;

/** `evals/run.ts`, `src/chat.eval.ts`, `scripts/run-evals.ts`. */
export function isEvalFile(file: string): boolean {
  const parts = file.replace(CODE_FILE, '').split('/');
  const name = parts.pop()!;
  return (
    EVAL_NAME.test(name) ||
    parts.some((p) => /^_*eval(?:s|uations?)?_*$/.test(p))
  );
}

/** What one script runs. */
export interface EvalRun {
  /** The folder of its `package.json`, and its name. */
  dir: string;
  key: string;
  /** The code files that it runs. */
  entries: string[];
  /** Those that it may run or read. */
  maybe: string[];
  /** It also runs something that is not followed. */
  isOpen: boolean;
}

interface Repository {
  manifests: readonly Manifest[];
  shellTexts?: ReadonlyMap<string, string>;
  sources?: ReadonlyMap<string, ts.SourceFile>;
  tests?: readonly string[];
}
const NO_SHELLS: ReadonlyMap<string, string> = new Map();
const NO_SOURCES: ReadonlyMap<string, ts.SourceFile> = new Map();

/** Commands that are read apart (`bash -c "…"`), only set something, or
 * install (`npm ci`). */
function runsNoEval(words: readonly string[]): boolean {
  const program = programOf(words[0]);
  if (/^(?:source|\.)$/.test(program)) return true;
  if (/^(?:ba|z|da|k)?sh$/.test(program))
    return words.some((w) => /^-\w*c$/.test(w));
  return (
    /^(?:npm|pnpm|yarn)$/.test(program) && !words.some((w) => /^run/.test(w))
  );
}

/** What a script or a step runs by itself or through others. */
function readRun({
  run,
  dir,
  manifests,
  shellTexts = NO_SHELLS,
  sources = NO_SOURCES,
  tests = [],
}: Repository & { run: string; dir: string }) {
  const { scripts, others, runners, isCut } = runsOf(
    { run, dir, sure: true },
    { manifests, shellTexts }
  );
  /** The file of that name; `tsx scripts/eval` runs `scripts/eval.ts`. */
  const fileAt = (at: string | null, name: string) => {
    const isPlain = at !== null && !/[$*~{]|^\/|\.sh$/.test(name);
    const place = isPlain ? under(at, name) : null;
    const specifier = `./${place}`;
    return resolveImport({ from: '', specifier, files: sources }) ?? place;
  };
  const entries = new Set<string>();
  const maybe = new Set<string>();
  /** The commands that are not followed. */
  const open: (readonly string[])[] = [];
  for (const { words, at, isGuess } of others) {
    if (runsNoEval(words)) continue;
    const program = programRun(words);
    const file = program?.file ? fileAt(at, program.file) : null;
    if (file) (isGuess || program!.isGuess ? maybe : entries).add(file);
    if (!file || !sources.has(file)) open.push(words);
    for (const word of program?.args ?? []) {
      const given = CODE_FILE.test(word) ? fileAt(at, word) : null;
      if (given && sources.has(given)) maybe.add(given);
    }
  }
  for (const runner of runners) {
    const { paths, isUnclear, configs } = runner.tests;
    const named = tests.filter(
      (file) =>
        takes(runner, file) !== 'no' &&
        (paths.length === 0 || namesTest({ runner, file }) !== false)
    );
    for (const file of named)
      (paths.length > 0 && takes(runner, file) === 'yes' ? entries : maybe).add(
        file
      );
    const isLost = tests.length > 0 && named.length === 0;
    if (isUnclear || configs.length > 0 || isLost)
      open.push([runner.name, ...paths, ...configs]);
  }
  return {
    entries: [...entries].sort(),
    maybe: [...maybe].sort(),
    open,
    isOpen: isCut || open.length > 0,
    scripts,
  };
}

/** The scripts whose key says that they are evals. What one of them runs only
 * by calling another is left to that one. */
export function evalRuns({
  key: name = EVAL_KEY,
  ...repository
}: Repository & { key?: RegExp }): EvalRun[] {
  const all = repository.manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts)
      .filter((key) => name.test(key))
      .sort()
      .map((key) => {
        const run = scriptOf({ scripts }, key)!;
        return { dir, key, ...readRun({ run, dir, ...repository }) };
      })
  );
  return all.map(({ dir, key, entries, maybe, isOpen, scripts }) => {
    const called = all.filter((a) =>
      scripts.some((s) => s.dir === a.dir && s.name === a.key)
    );
    const own = entries.filter(
      (e) => !called.some((a) => a.entries.includes(e))
    );
    return { dir, key, entries: own, maybe, isOpen };
  });
}

/** Something that may run an eval. */
export interface EvalDoubt {
  /** What a person has to open. */
  evidence: string;
  /** The files that it may run; null when it may run any. */
  files: readonly string[] | null;
}

/** Everything that looks like an eval, and is none that a script surely runs. */
export function evalDoubts({
  evals,
  workflows = [],
  ...repository
}: Repository & {
  evals: readonly EvalRun[];
  workflows?: readonly Workflow[];
}): EvalDoubt[] {
  const looked = ({
    evidence,
    name,
    ...step
  }: {
    evidence: string;
    name: string;
    run: string;
    dir: string;
  }): EvalDoubt[] => {
    const isNamed = EVAL_NAME.test(name);
    const { entries, maybe, open, isOpen } = readRun({
      ...step,
      ...repository,
      // For another script it is enough to know which commands stay open.
      tests: isNamed ? repository.tests : [],
    });
    if (isNamed)
      return [{ evidence, files: isOpen ? null : [...entries, ...maybe] }];
    // `evalite`, `promptfoo eval`; not `webpack --devtool eval`.
    const isEval = open.some(
      (words) =>
        /eval/i.test(programOf(words[0])) ||
        words.some(
          (w, i) => !`${words[i - 1]} ${w}`.includes('--') && EVAL_NAME.test(w)
        )
    );
    return isEval ? [{ evidence, files: null }] : [];
  };
  const scripts = repository.manifests.flatMap(({ dir, scripts: own }) =>
    Object.entries(own).flatMap(([key, run]) =>
      EVAL_KEY.test(key)
        ? []
        : looked({
            evidence: `"${key}" ${manifestFile(dir)}`,
            name: key,
            run,
            dir,
          })
    )
  );
  const steps = workflows.flatMap((wf) =>
    'error' in wf
      ? []
      : wf.steps.flatMap(({ run, dir }) =>
          looked({
            evidence: wf.file,
            name: wf.file.replace(/^.*\/|\.\w+$/g, ''),
            run,
            dir,
          })
        )
  );
  // `"eval": "echo todo"` says that there is none yet.
  const isNone =
    evals.length > 0 &&
    evals.every((e) => !e.isOpen && e.entries.length + e.maybe.length === 0);
  const all = isNone ? [] : [...(repository.sources ?? NO_SOURCES).keys()];
  const byName = filesByName(all);
  /** `eval-chat.test.ts` beside `eval-chat.ts` tests the eval. */
  const testsOne = (file: string) =>
    repository.tests?.includes(file) &&
    byName.has(programName(file.replace(/\.(?:test|spec)(?=\.\w+$)/, '')));
  const files = all.filter((file) => isEvalFile(file) && !testsOne(file));
  return [
    ...evals.flatMap(({ dir, key, entries, maybe, isOpen }) => [
      ...entries.map((entry) => ({ evidence: entry, files: [entry] })),
      {
        evidence: `"${key}" ${manifestFile(dir)}`,
        files: isOpen ? null : maybe,
      },
    ]),
    ...scripts,
    ...steps,
    ...files.map((file) => ({ evidence: file, files: [file] })),
  ];
}
