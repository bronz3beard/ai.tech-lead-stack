/**
 * Which test files the steps of a pull request run: a step is followed through
 * package scripts and `.sh` files to the commands behind them. A test counts as
 * run only when a known runner takes it: in a folder above it, without a
 * pattern that may leave it out, in a command that always runs and whose
 * failure fails the step. An unknown program that may run tests gives "maybe".
 * Pure.
 */
import path from 'node:path';

import { oncePer } from './ast';
import { globFits } from './globs';
import {
  isPlaceUnknown,
  type Manifest,
  packagesRun,
  type ScriptText,
  shellPlaces,
  under,
} from './package-scripts';
import { pythonStep } from './python-ci';
import {
  type Command,
  commandsIn,
  programOf,
  RUNS_NO_OTHER,
} from './shell-commands';
import type { SettingsOf } from './test-settings';
import { isTest, isTestPath } from './walk';

/** A step of a workflow. */
export interface Step {
  run: string;
  /** The folder it runs in. */
  dir: string;
  /** Every pull request runs it, and fails with it. */
  sure: boolean;
}
export interface Repo {
  manifests: readonly Manifest[];
  /** The `.sh` files that scripts and steps call. */
  shellTexts: ReadonlyMap<string, string>;
  /** What the settings of each runner say. Without it, those in files with the
   * usual names are taken to leave out no test. */
  settings?: SettingsOf;
}

/** Whether a test is run. */
type Answer = 'yes' | 'maybe' | 'no';

/** Which tests a runner is told to run: all that it finds without `paths`. */
interface Choice {
  /** The paths and patterns that it names. */
  paths: string[];
  leavesOut: string[];
  configs: string[];
  /** Another flag may choose some of them. */
  isUnclear: boolean;
}
export interface Runner {
  name: string;
  tests: Choice;
  /** Its folder; null when a variable gives it. */
  at: string | null;
  isSure: boolean;
  /** Whether its settings surely take a file. */
  takes?: ReturnType<SettingsOf>;
}

/** What is behind a step. */
interface Runs {
  scripts: { dir: string; name: string; isSure: boolean }[];
  runners: Runner[];
  /** The other commands that may run something, and those that run a script in
   * a folder that is not known. */
  others: (Pick<Command, 'words' | 'isGuess'> & Pick<Runner, 'at'>)[];
  /** Another command that may run tests. */
  isUnclear: boolean;
  /** There is more than was read. */
  isCut: boolean;
  /** The answer for each test that was asked for. */
  known: Map<string, Answer>;
}
/** No real step runs more, or leads to more scripts and shell files. */
const MAX_COMMANDS = 1_000;
const MAX_TEXTS = 1_000;

/** `test`, `test:unit`, `run-tests.sh`, `e2e.spec.ts`; not `latest`. */
const NAMES_TESTS =
  /(?:^|[^A-Za-z])(?:[Tt]ests?|[Ss]pecs?)(?![a-z])|[a-z]Tests?(?![a-z])/;

/** A text that a step runs: its own, a package script or a shell file. */
interface Reading extends ScriptText {
  dir: string;
  stops: boolean;
  isSure: boolean;
  isForTests: boolean;
  /** The same for the same text in the same place. */
  key: string;
  /** The command that runs it adds words of its own. */
  hasArgs?: boolean;
}
const reading = (next: Omit<Reading, 'key'>): Reading => {
  const { dir, from, text, isSure } = next;
  return {
    ...next,
    key: JSON.stringify([dir, from, from === undefined ? text : '', isSure]),
  };
};
/** What a text runs by itself, and the texts behind it. */
type Own = Pick<Runs, 'scripts' | 'runners' | 'others' | 'isUnclear'> & {
  next: Reading[];
};

function readText(
  from: Reading,
  { manifests, shellTexts, settings }: Repo
): Own {
  const out: Own = {
    scripts: [],
    runners: [],
    others: [],
    isUnclear: false,
    next: [],
  };
  const { dir } = from;
  const placesOf = shellPlaces(from);
  const read = (c: Command): void => {
    const isSure = from.isSure && c.isSure;
    const at =
      c.folder === null || dir.includes('$') ? null : under(dir, c.folder);
    const { words, isGuess } = c;
    const addOther = () => {
      if (!runsNoOther(words)) out.others.push({ words, isGuess, at });
    };
    if (c.call) {
      const { name } = c.call;
      // A script in a folder that a variable gives.
      if (isPlaceUnknown(c.call, dir)) {
        out.isUnclear ||= from.isForTests || namesTests([name]);
        addOther();
      }
      const places = packagesRun({ manifests, dir, call: c.call });
      for (const m of places) {
        const isRun = isSure && !m.isMaybe;
        out.scripts.push({ dir: m.dir, name, isSure: isRun });
        const args = (c.args ?? []).map((a) => `'${a}'`).join(' ');
        for (const key of [`pre${name}`, name, `post${name}`]) {
          const text = m.scripts[key];
          const isForTests = from.isForTests || NAMES_TESTS.test(key);
          const hasArgs = key === name && args !== '';
          if (text)
            out.next.push(
              reading({
                text: hasArgs ? `${text} ${args}` : text,
                dir: m.dir,
                stops: false,
                isSure: isRun,
                isForTests,
                hasArgs,
              })
            );
        }
      }
      if (places.length === 0) c.program?.forEach(read);
      return;
    }
    const files = placesOf([c]).filter((f) => shellTexts.has(f));
    for (const file of files) {
      const text = shellTexts.get(file)!;
      out.next.push(
        reading({
          text,
          from: file,
          dir: at ?? '$X',
          isSure,
          stops: /^\s*set\s+-\w*e|errexit|^#!.*\s-\w*e/m.test(text),
          isForTests:
            from.isForTests || NAMES_TESTS.test(path.posix.basename(file)),
        })
      );
    }
    if (files.length > 0) return;
    const runner = runnerOf(words);
    const tests = runner && choiceOf(runner);
    if (!runner) {
      out.isUnclear ||= mayTest(words, from.isForTests);
      addOther();
    } else if (tests)
      out.runners.push({
        name: runner.name,
        tests,
        at,
        isSure,
        takes:
          at === null
            ? undefined
            : settings?.({ name: runner.name, at, given: tests.configs }),
      });
  };
  commandsIn(from).forEach(read);
  return out;
}

/** The test runners that a text starts by itself. */
export const runnersIn = (
  { run, dir }: Pick<Step, 'run' | 'dir'>,
  repo: Repo
): Runner[] =>
  readText(
    reading({ text: run, dir, stops: true, isSure: true, isForTests: false }),
    repo
  ).runners;

/** Follows a step through all the texts behind it. Scripts call each other, so
 * `read` gives what each of them runs by itself, read once for all steps. */
function readRuns(step: Step, read: (from: Reading) => Own): Runs {
  const out: Runs = {
    scripts: [],
    runners: [],
    others: [],
    isUnclear: false,
    isCut: false,
    known: new Map(),
  };
  const add = <T>(all: T[], more: readonly T[]) => {
    for (const one of more)
      if (all.length < MAX_COMMANDS) all.push(one);
      else out.isCut = true;
  };
  const todo = [
    reading({
      text: step.run,
      dir: step.dir,
      stops: true,
      isSure: step.sure,
      isForTests: false,
    }),
  ];
  const seen = new Set<string>();
  // The list grows while it is read.
  for (const from of todo) {
    const own = read(from);
    for (const next of own.next) {
      if (seen.has(next.key)) continue;
      seen.add(next.key);
      out.isCut ||= todo.length === MAX_TEXTS;
      if (!out.isCut) todo.push(next);
    }
    for (const script of own.scripts) out.scripts.push(script);
    add(out.runners, own.runners);
    add(out.others, own.others);
    out.isUnclear ||= own.isUnclear;
  }
  if (!out.isCut) return out;
  const unsure = <T>(all: T[]) => all.map((x) => ({ ...x, isSure: false }));
  return {
    ...out,
    scripts: unsure(out.scripts),
    runners: unsure(out.runners),
    isUnclear: true,
  };
}

const ONE_WORD = /^(?:jest|vitest|mocha|ava)$/;
const TWO_WORDS = /^(?:playwright|react-scripts|bun|deno) test$/;
/** The test runner that a command is, with its arguments. */
function runnerOf(
  words: readonly string[]
): { name: string; args: string[] } | null {
  const name = programOf(words[0]);
  if (ONE_WORD.test(name)) return { name, args: words.slice(1) };
  const two = `${name} ${words[1]}`;
  if (TWO_WORDS.test(two)) return { name: two, args: words.slice(2) };
  if (!/^(?:node|tsx)$/.test(name)) return null;
  if (words.includes('--test'))
    return {
      name: 'node --test',
      args: words.slice(1).filter((w) => w !== '--test'),
    };
  // `node --x node_modules/jest/bin/jest.js`
  const at = words.findIndex((w, i) => i > 0 && !w.startsWith('-'));
  const own = programOf(words[at]).replace(/\.[cm]?js$/, '');
  return at > 0 && ONE_WORD.test(own)
    ? { name: own, args: words.slice(at + 1) }
    : null;
}

/** It runs no test: it lists them or prints help. */
const RUNS_NONE =
  /^(?:--?(?:version|help|list|listTests|list-tests|showConfig|init|clearCache|dry-run|v|h)|bench|list|init|typecheck)$/i;
/** Flags that say nothing about which tests run. Any other flag may choose some
 * of them, and the word after it may be its value. */
const ALONE =
  /^(?:--|-[Abiu]|--(?:ci|coverage|run|runInBand|in-band|silent|verbose|quiet|json|bail|exit|force-?[eE]xit|detectOpenHandles|passWithNoTests|watch(?:All)?|recursive|parallel|serial|isolate|colors?|check-leaks|forbid-only|fail-fast|headless|expand|logHeapUsage|(?:clear|reset|restore)Mocks|collectCoverage|testLocationInResults|randomize|full-trace|sequence\.\w+|typecheck|tap|(?:update-?|test-update-)[sS]napshots?|notify|no(?:-[\w-]+|[A-Z]\w*)|(?:experimental|allow|enable|trace)-.*|test-force-exit))$/;
const HAS_VALUE =
  /^(?:-[wjr]|--(?:(?:max|min)-?workers|workers|jobs|reporters?|outputFile(?:\.\w+)?|(?:test-?|hook-?)?timeout|env|environment|pool|coverage(?:[A-Z]\w*|\.\w+)|collectCoverageFrom|seed|ui|slow|globals|retry|retries|require|import|loader|preload|experimental-(?:loader|config-file)|test-(?:reporter(?:-destination)?|concurrency|timeout|isolation|coverage-\w+)|unhandled-rejections|notifyMode|node-(?:option|arguments)|sequence\.(?:hooks|setupFiles|seed)|trace-(?:event-(?:categories|file-pattern)|require-module)|allow-fs-(?:read|write)|max-old-space-size|env-file|conditions|logLevel|extension|cacheDirectory|browser|trace))$/i;
/** For these of jest, every word up to the next flag is a value. */
const HAS_VALUES =
  /^--(?:reporters|coverageReporters|setupFiles(?:AfterEnv)?|(?:transform|coveragePath|modulePath|watchPath)IgnorePatterns)$/;
const CHOOSES_BY_VALUES =
  /^--(?:projects|(?:select|ignore)Projects|roots|testMatch|testRegex|testPathPatterns?|testPathIgnorePatterns)$/;
/** How many words are its value, and whether it may choose some of the tests. */
type Flag = readonly [values: number, mayChoose: boolean];
const JEST = /^(?:jest|react-scripts test)$/;
/** Flags that mean something else for one runner. */
const OWN: readonly (readonly [runner: RegExp, flag: RegExp, Flag])[] = [
  [
    /^mocha$/,
    /^(?:-[bcpwCS]|--(?:diff|inline-diffs|sort|fail-zero|delay|invert))$/,
    [0, false],
  ],
  [/^mocha$/, /^-u$/, [1, false]],
  [/^ava$/, /^-[stuvw]$/, [0, false]],
  [
    /^vitest$/,
    /^(?:-w|--(?:globals|ui|coverage\.(?:skipFull|enabled|clean|cleanOnRerun|reportOnFailure|allowExternal|excludeAfterRemap|autoAttachSubprocess)))$/,
    [0, false],
  ],
  [/^vitest$/, /^-[ru]$/, [1, true]],
  [JEST, /^(?:-e|--runTestsByPath)$/, [0, false]],
  [JEST, /^(?:-[of]|--only(?:Changed|Failures))$/, [0, true]],
  [JEST, HAS_VALUES, [Infinity, false]],
  [JEST, CHOOSES_BY_VALUES, [Infinity, true]],
  [/^node/, /^--test-only$/, [0, true]],
];
const ownFlag = (runner: string, flag: string) =>
  OWN.find(([r, f]) => r.test(runner) && f.test(flag))?.[2];
const flagOf = (flag: string): Flag => {
  if (HAS_VALUE.test(flag)) return [1, false];
  return ALONE.test(flag) ? [0, false] : [1, true];
};
/** Flags whose value names tests, as a word without a flag does. */
const NAMES_PATHS = /^--(?:testPathPatterns?|dir|spec)$/;
const LEAVES_OUT = /^--(?:testPathIgnorePatterns|exclude|ignore)$/;
const CONFIG = /^(?:-c|--config)$/;
/** The config that a runner takes by itself; one with another name may choose
 * some of the tests. */
const USUAL_CONFIG =
  /^(?:\.mocharc|(?:jest|vitest|vite|playwright)\.config)\.\w+$/;

/** What the arguments of a runner say; null when it runs no test. */
function choiceOf({
  name,
  args,
}: {
  name: string;
  args: readonly string[];
}): Choice | null {
  const out: Choice = {
    paths: [],
    leavesOut: [],
    configs: [],
    isUnclear: false,
  };
  for (let i = 0; i < args.length; i += 1) {
    const [flag, inline] = /^-.*?=/.test(args[i])
      ? args[i].split(/=(.*)/)
      : [args[i]];
    const own = ownFlag(name, flag);
    if (!own && RUNS_NONE.test(flag)) return null;
    // `vitest run`, `--bail 1`, `--silent passed-only`
    if (
      (i === 0 && /^(?:run|watch|dev)$/.test(flag)) ||
      /^(?:\d+|passed-only)$/.test(flag)
    )
      continue;
    if (!flag.startsWith('-')) {
      out.paths.push(flag);
      continue;
    }
    const [values, mayChoose] = own ?? flagOf(flag);
    const given = inline === undefined ? [] : [inline];
    while (inline === undefined && given.length < values) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('-')) break;
      given.push(next);
      i += 1;
    }
    if (NAMES_PATHS.test(flag)) out.paths.push(...given);
    else if (LEAVES_OUT.test(flag)) out.leavesOut.push(...given);
    else if (!own && CONFIG.test(flag)) out.configs.push(...given);
    // With a variable in it, each part of the tests has its own run.
    else if (mayChoose && !(flag === '--shard' && given[0]?.includes('$')))
      out.isUnclear = true;
  }
  // Without a path mocha reads only this folder. An unclear flag may have
  // taken the path.
  if (name === 'mocha' && out.paths.length === 0 && !out.isUnclear)
    out.paths.push('./test/');
  return out;
}

/** A path without a pattern. */
const PLAIN = /^[\w@./+-]+$/;
/** Whether a path or a pattern names `file`; null when it is not understood. */
function names({
  pattern,
  file,
  at,
  isPart,
}: {
  pattern: string;
  file: string;
  at: string;
  /** The runner looks for the words anywhere in the path. */
  isPart: boolean;
}): boolean | null {
  const own = path.posix.join(at, pattern).replace(/\/$/, '');
  if (own.startsWith('..')) return null;
  if (PLAIN.test(pattern))
    return (
      own === '.' ||
      file === own ||
      file.startsWith(`${own}/`) ||
      (isPart && file.includes(pattern.replace(/^\.\//, '')))
    );
  return /[$\\()|^[\]!]/.test(pattern) ? null : globFits(own, file);
}

/** They look for the words of a path from its start, not anywhere. */
const FROM_THE_START = /^(?:node|deno|mocha|ava)/;
/** Whether the paths that a runner gets name the test `file`; null when that is
 * not known. */
export function namesTest({
  runner: { name, tests, at },
  file,
  paths = tests.paths,
}: {
  runner: Runner;
  file: string;
  paths?: readonly string[];
}): boolean | null {
  if (at === null) return null;
  const isPart = !FROM_THE_START.test(name);
  const all = paths.map((pattern) => names({ pattern, file, at, isPart }));
  return all.includes(true) || (all.includes(null) ? null : false);
}

/** They run each file that they are given, whatever it is called. The others
 * take only names that their settings know. */
const TAKES_ANY_NAME = /^(?:node|mocha)/;
/** A path to files, not to a folder. */
const NAMES_FILES = /[*{?]|\.\w+$/;
/** Whether a runner gets the file by a path or a pattern, and surely takes it
 * whatever it is called. */
export function isGiven(runner: Runner, file: string): boolean {
  if (!TAKES_ANY_NAME.test(runner.name)) return false;
  const paths = runner.tests.paths.filter((p) => NAMES_FILES.test(p));
  return paths.length > 0 && namesTest({ runner, file, paths }) === true;
}
/** Their settings say which names they take. */
const KNOWS_NAMES = /^(?:jest|vitest|playwright test)$/;
/** Whether a runner may take a file with tests that has no usual name for one: by
 * a path, by its settings, or in the folder `test`. */
export function mayTakeOther(runner: Runner, file: string): boolean {
  if (takes(runner, file) === 'no') return false;
  const isNamed =
    runner.tests.paths.length > 0 && namesTest({ runner, file }) !== false;
  return (
    isNamed ||
    (KNOWS_NAMES.test(runner.name)
      ? runner.takes?.(file) === true
      : isTestPath(file))
  );
}

/** Whether a runner takes the test `file`. */
export function takes(runner: Runner, file: string): Answer {
  const { name, tests, at, isSure } = runner;
  if (at === null) return 'maybe';
  const isIn = (folder: string) =>
    folder === '.' || file.startsWith(`${folder}/`);
  if (!isIn(at)) return 'no';
  const isHit = namesTest({ runner, file }) === true;
  const isUsual = (config: string) =>
    USUAL_CONFIG.test(path.posix.basename(config)) &&
    isIn(path.posix.join(at, path.posix.dirname(config)));
  // Which tests are its own is in its config, but the name often says it.
  const isOther =
    name === 'playwright test' &&
    !isHit &&
    !/e2e|playwright|\.spec\./.test(file);
  const isSome =
    tests.isUnclear ||
    isOther ||
    (tests.paths.length > 0 && !isHit) ||
    (!isTest(file) && !KNOWS_NAMES.test(name) && !isGiven(runner, file)) ||
    namesTest({ runner, file, paths: tests.leavesOut }) !== false ||
    tests.leavesOut.some((p) => !PLAIN.test(p)) ||
    !(runner.takes?.(file) ?? tests.configs.every(isUsual));
  return isSure && !isSome ? 'yes' : 'maybe';
}

/** Programs of other languages: they run no test in TypeScript. */
const OTHER_LANGUAGE =
  /^(?:go|cargo|dotnet|swift|flutter|dart|mix|rspec|phpunit)$/;
/** `make ci`, `node scripts/check.mjs`, `x -- jest`: it may run all tests. */
const RUNS_ALL =
  /^(?:(?:ci|check|verify|all)(?:\.\w+)?|jest|vitest|mocha|ava)$/;

const namesTests = (words: readonly string[]) =>
  words.some((w) => RUNS_ALL.test(programOf(w)) || NAMES_TESTS.test(w));

/** Whether a command runs no other program. */
function runsNoOther(words: readonly string[]): boolean {
  const program = programOf(words[0]);
  // `./scripts/test` is not the `test` of the shell.
  return RUNS_NO_OTHER.has(program === 'test' ? words[0] : program);
}

/** Whether a command that is no known runner may run tests. */
function mayTest(words: readonly string[], isForTests: boolean): boolean {
  const program = programOf(words[0]);
  if (runsNoOther(words) || OTHER_LANGUAGE.test(program)) return false;
  // A script whose name is not known: `npm run $NAME`, `npm run test:*`, `pnpm
  // run /^test:/`.
  if (/^(?:npm|pnpm|yarn|bun)$/.test(program))
    return (
      words.some((w) => /^(?:run|test)$/.test(w)) &&
      words.some((w) => /^\/|[$*`{(]/.test(w) || NAMES_TESTS.test(w))
    );
  const mayRun = isForTests || program.startsWith('$') || namesTests(words);
  // `python -m pytest` runs Python tests only.
  return mayRun && !pythonStep({ run: words.join(' '), manifests: [] }).runs;
}

/** Each step is read once for all touchpoints and tests, and so is each text. */
const readOnce = oncePer((_: Repo['shellTexts']) =>
  oncePer((__: Repo['manifests']) =>
    oncePer((___: SettingsOf) => ({
      steps: new Map<string, Runs>(),
      texts: new Map<string, Own>(),
    }))
  )
);
const NOT_GIVEN: SettingsOf = () => () => true;
export function runsOf(step: Step, repo: Repo): Runs {
  const { steps, texts } = readOnce(repo.shellTexts)(repo.manifests)(
    repo.settings ?? NOT_GIVEN
  );
  const readKnown = (from: Reading): Own => {
    // Words that grow from script to script would fill the memory.
    if (from.hasArgs) return readText(from, repo);
    const key = `${from.key} ${from.stops} ${from.isForTests}`;
    const own = texts.get(key) ?? readText(from, repo);
    texts.set(key, own);
    return own;
  };
  const key = JSON.stringify([step.dir, step.run, step.sure]);
  const runs = steps.get(key) ?? readRuns(step, readKnown);
  steps.set(key, runs);
  return runs;
}

/** What a step does for the test `file`. */
export function stepRuns(step: Step, file: string, repo: Repo): Answer {
  const { runners, isUnclear, known } = runsOf(step, repo);
  const before = known.get(file);
  if (before) return before;
  let answer: Answer = isUnclear ? 'maybe' : 'no';
  for (const runner of runners) {
    const own = takes(runner, file);
    if (own !== 'no') answer = own;
    if (own === 'yes') break;
  }
  known.set(file, answer);
  return answer;
}

/** The names of the test runners a step surely runs. */
export const runnersOf = (step: Step, repo: Repo): string[] =>
  runsOf(step, repo).runners.flatMap((r) => (r.isSure ? [r.name] : []));
