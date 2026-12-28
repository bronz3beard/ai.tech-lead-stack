/**
 * What the evals of a repository run. A script for evals is followed, as the
 * steps of a pull request are, through other scripts and `.sh` files to the
 * programs and the test runners behind it. What looks like an eval and cannot
 * be followed is a doubt: it may cover any call. Pure.
 */
import path from 'node:path';

import type ts from 'typescript';

import { oncePer } from './ast';
import { manifestFile } from './detect-controls';
import type { Workflow } from './detect-gates';
import { type Reach, reachIn } from './eval-reach';
import { filesByName, programName, resolveImport } from './import-graph';
import {
  CODE_FILE,
  type Manifest,
  programRun,
  scriptOf,
  under,
} from './package-scripts';
import { programOf } from './shell-commands';
import { hasTest, isProgram, waitsForSetting } from './test-files';
import type { Mocks } from './test-mocks';
import { isGiven, namesTest, runsOf, takes } from './test-runs';
import type { SettingsOf } from './test-settings';
import { EVAL_NAME, isEvalFile } from './walk';
import { replacesModel } from './way-to-call';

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
  /** Those that it may run or read. */
  maybe: string[];
  /** It also runs something that is not followed. */
  isOpen: boolean;
  /** Each file that a test runner runs, with the settings of that runner. */
  settings?: ReadonlyMap<string, readonly ts.SourceFile[]>;
}

interface Repository {
  manifests: readonly Manifest[];
  shellTexts?: ReadonlyMap<string, string>;
  sources?: ReadonlyMap<string, ts.SourceFile>;
  tests?: readonly string[];
  settings?: SettingsOf;
  /** What the tests mock. */
  mocks?: ReadonlyMap<string, Mocks>;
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

/** `evalite`, `promptfoo eval`; not `webpack --devtool eval`. */
const looksLikeEval = oncePer(
  (words: readonly string[]) =>
    /eval/i.test(programOf(words[0])) ||
    words.some(
      (w, i) => !`${words[i - 1]} ${w}`.includes('--') && EVAL_NAME.test(w)
    )
);

type Other = ReturnType<typeof runsOf>['others'][number];
/** Reads a command of a script or a step in `dir` that is no test runner. */
function readerIn(dir: string, sources: ReadonlyMap<string, ts.SourceFile>) {
  /** The file of that name; `tsx scripts/eval` runs `scripts/eval.ts`. It is a
   * guess below a folder that a variable gives. */
  const fileAt = (at: string | null, name: string) => {
    const inFolder = name.replace(/^\$\{?\w+\}?\//, '');
    const isGuess = at === null || inFolder !== name;
    if (/[$*~{]|^\/|\.sh$/.test(inFolder)) return null;
    for (const folder of isGuess ? [dir, ''] : [at]) {
      const place = under(folder, inFolder);
      const specifier = `./${place}`;
      const file = resolveImport({ from: '', specifier, files: sources });
      if (file ?? (isGuess ? null : place))
        return { file: file ?? place!, isGuess };
    }
    return null;
  };
  return ({ words, at, isGuess }: Other) => {
    if (runsNoEval(words)) return null;
    const program = programRun(words);
    const found = program?.file ? fileAt(at, program.file) : null;
    return {
      file: found?.file,
      isMaybe: isGuess || !!program?.isGuess || !!found?.isGuess,
      /** The files that it names. */
      named: (program?.args ?? []).flatMap((word) => {
        const given = CODE_FILE.test(word) ? fileAt(at, word) : null;
        return given && sources.has(given.file) ? [given.file] : [];
      }),
      /** It is not followed. */
      isOpen: !found || !sources.has(found.file),
    };
  };
}

/** Flags of evalite that choose no evals. */
const FLAG_OF_EVALITE =
  /^--(?:hideTable|no-cache|(?:threshold|outputPath)=.*)$/;
/** What `evalite [run|watch|serve] [path]` runs: every `*.eval.ts` below its
 * folder whose path holds that word (https://v1.evalite.dev/api/cli), with its
 * settings and those of vitest, which runs them. Null for another command, and
 * where the settings may choose too. */
function evaliteRun(
  { words, at, isGuess }: Other,
  sources: ReadonlyMap<string, ts.SourceFile>
) {
  if (programOf(words[0]) !== 'evalite' || at === null || isGuess) return null;
  const args = words
    .slice(/^(?:run|watch|serve)$/.test(words[1]) ? 2 : 1)
    .filter((w, i, all) => !/^--(?:threshold|outputPath)$/.test(all[i - 1]))
    .filter((w) => !/^--(?:threshold|outputPath)$/.test(w))
    .filter((w) => !FLAG_OF_EVALITE.test(w));
  const [wanted = '', ...more] = args;
  if (more.length > 0 || /^-|[$*`]|^(?:export|install)$/.test(wanted))
    return null;
  const settings = [...sources.values()].filter(
    ({ fileName }) =>
      path.posix.relative(at, path.posix.dirname(fileName)) === '' &&
      /^(?:evalite|vitest|vite)\.config\.\w+$/.test(
        path.posix.basename(fileName)
      )
  );
  if (settings.some((s) => /\b(?:exclude|projects|workspace)\b/.test(s.text)))
    return null;
  const files = [...sources.keys()].filter((file) => {
    const own = path.posix.relative(at, file);
    const isBelow = !own.startsWith('../') && /\.eval\.m?ts$/.test(own);
    return isBelow && own.includes(wanted.replace(/^\.\//, ''));
  });
  return files.length > 0 ? { files, settings } : null;
}

/** What the scripts and steps of a repository run by themselves or through
 * others. They call each other, so each command is read once. */
function runReader({
  manifests,
  shellTexts = NO_SHELLS,
  sources = NO_SOURCES,
  tests = [],
  settings,
}: Repository) {
  const readers = new Map<string, ReturnType<typeof readerIn>>();
  const readerOf = (dir: string) => {
    const reader = readers.get(dir) ?? oncePer(readerIn(dir, sources));
    readers.set(dir, reader);
    return reader;
  };
  const runs = (step: { run: string; dir: string }) =>
    runsOf({ ...step, sure: true }, { manifests, shellTexts, settings });
  const readRun = (step: { run: string; dir: string }) => {
    const { scripts, others, runners, isCut } = runs(step);
    const read = readerOf(step.dir);
    const entries = new Set<string>();
    const maybe = new Set<string>();
    const settingsOf = new Map<string, readonly ts.SourceFile[]>();
    let isOpen = isCut;
    for (const other of others) {
      const ofEvalite = evaliteRun(other, sources);
      for (const file of ofEvalite?.files ?? []) {
        entries.add(file);
        settingsOf.set(file, ofEvalite!.settings);
      }
      const command = ofEvalite ? null : read(other);
      if (!command) continue;
      isOpen ||= command.isOpen;
      if (command.file) (command.isMaybe ? maybe : entries).add(command.file);
      for (const file of command.named) maybe.add(file);
    }
    for (const runner of runners) {
      const { paths, isUnclear, configs } = runner.tests;
      // `--config vitest.eval.config.ts` with `include: ['evals/**/*.eval.ts']`
      const isChosen =
        paths.length === 0 && configs.length > 0 && !!runner.takes?.isChosen;
      const named = [
        ...tests.filter(
          (file) => paths.length === 0 || namesTest({ runner, file }) !== false
        ),
        ...[...sources.keys()].filter(
          (f) =>
            (isGiven(runner, f) || (isChosen && runner.takes!(f))) &&
            !tests.includes(f)
        ),
      ].filter((file) => takes(runner, file) !== 'no');
      for (const file of named) {
        const sf = sources.get(file);
        const isRun =
          (paths.length > 0 || isChosen) &&
          takes(runner, file) === 'yes' &&
          (!sf ||
            hasTest(sf) ||
            (runner.name === 'node --test' && isProgram(sf)));
        (isRun ? entries : maybe).add(file);
        if (isRun && runner.takes?.settings)
          settingsOf.set(file, runner.takes.settings);
      }
      isOpen ||=
        isUnclear || (configs.length > 0 && !isChosen) || named.length === 0;
    }
    return {
      entries: [...entries].sort(),
      maybe: [...maybe].sort(),
      isOpen,
      scripts,
      ...(settingsOf.size > 0 && { settings: settingsOf }),
    };
  };
  return {
    readRun,
    /** It runs something like an eval that is not followed. */
    leadsToEval: (step: { run: string; dir: string }) =>
      runs(step).others.some(
        (other) =>
          looksLikeEval(other.words) && readerOf(step.dir)(other)?.isOpen
      ),
  };
}

/** The scripts whose key says that they are evals. What one of them runs only
 * by calling another is left to that one. */
export function evalRuns({
  key: name = EVAL_KEY,
  ...repository
}: Repository & { key?: RegExp }): EvalRun[] {
  const { readRun } = runReader(repository);
  const all = repository.manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts)
      .filter((key) => name.test(key))
      .sort()
      .map((key) => {
        const run = scriptOf({ scripts }, key)!;
        return { dir, key, ...readRun({ run, dir }) };
      })
  );
  const nameOf = (dir: string, key: string) => JSON.stringify([dir, key]);
  const entriesOf = new Map(
    all.map((a) => [nameOf(a.dir, a.key), new Set(a.entries)])
  );
  return all.map(({ scripts, entries, ...run }) => {
    const called = [
      ...new Set(scripts.map((s) => nameOf(s.dir, s.name))),
    ].flatMap((name) => entriesOf.get(name) ?? []);
    const own = entries.filter((e) => !called.some((a) => a.has(e)));
    return { ...run, entries: own };
  });
}

/** Whether a `Makefile` or the like runs an eval, by its words: `eval:`, `npx
 * evalite`. Not the `eval "…"` of the shell, nor the `$(eval X := y)` of make. */
export const runsEval = (text: string) =>
  /(?<![A-Za-z]|\$\(|no-|unsafe-)eval(?:ite|s|uate|uations?)?(?![a-z]|\s+["'$`(])/.test(
    text.replace(/^\s*(?:#|\/\/).*$/gm, '')
  );

/** An eval that is not parsed, with its text when a shell can run it. */
export interface OtherEval {
  file: string;
  run?: string;
}

/** Something that may run an eval. */
export interface EvalDoubt extends Reach {
  /** What a person has to open. */
  evidence: string;
}

/** Everything that looks like an eval, and is none that a script surely runs. */
export function evalDoubts({
  evals,
  unwritten = new Set(),
  workflows = [],
  evalFiles = [],
  checksAnswer = () => false,
  ...repository
}: Repository & {
  evals: readonly EvalRun[];
  /** The files that a person still has to write: they cover nothing. */
  unwritten?: ReadonlySet<string>;
  workflows?: readonly Workflow[];
  evalFiles?: readonly OtherEval[];
  /** Whether a program or a test looks at what the model says. */
  checksAnswer?: (sf: ts.SourceFile) => boolean;
}): EvalDoubt[] {
  const { readRun, leadsToEval } = runReader(repository);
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
    if (!EVAL_NAME.test(name))
      return leadsToEval(step) ? [{ evidence, files: null }] : [];
    const { entries, maybe, isOpen } = readRun(step);
    return [{ evidence, files: isOpen ? null : [...entries, ...maybe] }];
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
  const doubts: EvalDoubt[] = [
    ...[...new Set(evals.flatMap((run) => run.entries))].map((entry) => ({
      evidence: entry,
      files: [entry],
    })),
    ...evals.map(({ dir, key, maybe, isOpen }) => ({
      evidence: `"${key}" ${manifestFile(dir)}`,
      files: isOpen ? null : maybe,
    })),
    ...scripts,
    ...steps,
    ...files.map((file) => ({ evidence: file, files: [file] })),
    ...(isNone ? [] : evalFiles).flatMap(({ file, run }) =>
      run === undefined
        ? [{ evidence: file, files: null }]
        : looked({ evidence: file, name: file, run, dir: '' })
    ),
  ];
  const reachOf = reachIn(repository);
  // A test or a program that asks the real model may be an eval under another
  // name.
  const tests = new Set(repository.tests);
  const known = new Set([...evals.flatMap((run) => run.entries), ...unwritten]);
  const live = [...(repository.sources ?? NO_SOURCES)].flatMap(([file, sf]) => {
    const mocks = repository.mocks?.get(file);
    const waits =
      tests.has(file) &&
      waitsForSetting(sf) &&
      !(mocks && replacesModel(mocks));
    const isKnown = known.has(file) || isEvalFile(file);
    return waits || (!isKnown && checksAnswer(sf)) ? [file] : [];
  });
  return [
    ...doubts.flatMap(({ evidence, files: own }) => {
      if (!own) return [{ evidence, files: null }];
      const written = own.filter((file) => !unwritten.has(file));
      const isLeft = written.length > 0 || own.length === 0;
      return isLeft ? [{ evidence, ...reachOf(written) }] : [];
    }),
    ...live.map((file) => ({ evidence: file, files: [file] })),
  ];
}
