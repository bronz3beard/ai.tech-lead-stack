/**
 * What the scripts for evals run: each is followed, as the steps of a pull
 * request are, through other scripts and `.sh` files to the programs and the
 * test runners behind it. Pure.
 */
import type ts from 'typescript';

import { resolveImport } from './import-graph';
import { type Manifest, programRun, scriptOf, under } from './package-scripts';
import { namesTest, runsOf, takes } from './test-runs';

/** `eval`, `evals`, `eval:local`, `test:eval`, `eval-summary`. */
export const EVAL_KEY = /(?:^|[:-])evals?(?=[:-]|$)/;
export const JUDGE_KEY = /(?:^|[:-])(?:evals?|audit)(?=[:-]|$)/;

/** What one script runs. */
export interface EvalRun {
  /** The folder of its `package.json`, and its name. */
  dir: string;
  key: string;
  /** The code files that it runs. */
  entries: string[];
}

interface Repository {
  manifests: readonly Manifest[];
  shellTexts?: ReadonlyMap<string, string>;
  sources?: ReadonlyMap<string, ts.SourceFile>;
  tests?: readonly string[];
}
const NO_SHELLS: ReadonlyMap<string, string> = new Map();
const NO_SOURCES: ReadonlyMap<string, ts.SourceFile> = new Map();

/** A script by its place, and what it runs by itself or through others. */
function readScript({
  dir,
  key,
  manifests,
  shellTexts = NO_SHELLS,
  sources = NO_SOURCES,
  tests = [],
}: Repository & Pick<EvalRun, 'dir' | 'key'>) {
  const run = scriptOf(
    manifests.find((m) => m.dir === dir),
    key
  )!;
  const { scripts, others, runners } = runsOf(
    { run, dir, sure: true },
    { manifests, shellTexts }
  );
  const entries = new Set<string>();
  for (const { words, at, isGuess } of others) {
    const program = programRun(words);
    const { file } = program ?? {};
    if (!file || at === null || isGuess || program?.isGuess) continue;
    const place = /[$*~{]|^\/|\.sh$/.test(file) ? null : under(at, file);
    if (place === null) continue;
    const specifier = `./${place}`;
    // `tsx scripts/eval` runs `scripts/eval.ts`.
    entries.add(
      resolveImport({ from: '', specifier, files: sources }) ?? place
    );
  }
  for (const runner of runners)
    for (const file of tests)
      if (namesTest({ runner, file }) && takes(runner, file) === 'yes')
        entries.add(file);
  return { dir, key, entries: [...entries].sort(), scripts };
}

/** The scripts whose name says that they are evals. One that only calls
 * another of them is left out: that one is in the list. */
export function evalRuns({
  key: name = EVAL_KEY,
  ...repository
}: Repository & { key?: RegExp }): EvalRun[] {
  const all = repository.manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts)
      .filter((key) => name.test(key))
      .sort()
      .map((key) => readScript({ dir, key, ...repository }))
  );
  return all.flatMap(({ scripts, entries, ...own }) => {
    const called = all.filter((a) =>
      scripts.some((s) => s.dir === a.dir && s.name === a.key)
    );
    const left = entries.filter(
      (e) => !called.some((a) => a.entries.includes(e))
    );
    return left.length > 0 ? [{ ...own, entries: left }] : [];
  });
}
