/**
 * Which Python tests are left out by the settings of pytest and by the words of
 * a command that runs tests: `-m`, `-k`, `--ignore`, `--deselect`, and the
 * folders and names that it takes tests from. One reader for both, and an
 * option that it does not know may leave out any test. Pure.
 */
import path from 'node:path';

import { globFits } from './globs';

/** A command that runs Python tests. */
export interface TestRun {
  isUnittest: boolean;
  /** `manage.py test`: Django's runner, on top of `unittest`. */
  isDjango?: boolean;
  /** The folder that it starts in; null when nobody can tell how it starts. */
  dir: string | null;
  /** Its words behind the name of the program. */
  words: readonly string[];
}

/** What is left out of one test file. */
export interface BySettings {
  /** The marks of the tests that are left out. */
  marks: ReadonlySet<string>;
  /** All tests of the file, or nobody can tell which. */
  isOut: boolean;
  /** One test, by the names of its classes and its own. */
  isTestOut: (names: readonly string[]) => boolean;
}

/** With more names than this nobody can tell in time what they leave out. */
const MAX_NAMES = 1_000;

/** Options that leave no test out. */
const FLAGS = new Set(
  [
    'verbose quiet exitfirst showlocals full-trace no-header no-summary',
    'strict strict-markers strict-config disable-warnings runxfail',
    'disable-pytest-warnings failed-first ff new-first nf cache-clear',
    'setup-show no-cov no-cov-on-fail cov-append cov-branch cov-reset',
    'benchmark-disable random-order forked self-contained-html json-report',
    'reuse-db create-db no-migrations nomigrations migrations instafail',
    'hypothesis-show-statistics disable-socket allow-unix-socket',
    'block-network xfail-tb force-sugar trace-config no-showlocals',
    'no-fold-skipped force-short-summary no-flaky-report headed',
    'suppress-no-test-exit-code doctest-modules nbval nbval-lax nbmake',
    'doctest-continue-on-failure doctest-ignore-import-errors',
    'mypy ruff ruff-format flake8 pylint black isort',
  ]
    .join(' ')
    .split(' ')
);
/** The same, with a value behind them. */
const VALUES = new Set(
  [
    'n r W numprocesses maxprocesses dist max-worker-restart pythonwarnings',
    'tb color code-highlight verbosity maxfail durations durations-min capture',
    'show-capture import-mode basetemp rootdir confcutdir junitxml junit-xml',
    'junit-prefix log-level log-format log-date-format log-cli-level',
    'log-cli-format log-cli-date-format log-file log-file-level log-file-mode',
    'cov cov-report cov-config cov-fail-under cov-context timeout',
    'timeout-method session-timeout reruns reruns-delay only-rerun retries',
    'retry-delay asyncio-mode html css json-report-file report-log md',
    'randomly-seed random-order-bucket random-order-seed hypothesis-seed',
    'hypothesis-profile hypothesis-verbosity allow-hosts record-mode',
    'vcr-record alluredir ds dc assert log-disable doctest-glob',
    'doctest-report parallel-threads iterations workers tests-per-worker',
    'browser base-url tracing screenshot video output slowmo device',
  ]
    .join(' ')
    .split(' ')
);
/** Settings that choose tests, given as `-o testpaths=a`. */
const CHOOSES = /^(?:testpaths|addopts|norecursedirs|python_\w+)\b/;
/** Without these plug-ins an `async` test does not run. */
const RUNS_ASYNC = /asyncio|anyio|trio/;
/** Only the shell or GitHub knows what stands there. */
const HIDDEN = /[$`]|\bEXPR\b/;

/** `# addopts = -k a`, `"tests", # not tests/live` */
const COMMENT = /(?:^|[ \t])#[^\n]*|^[ \t]*;[^\n]*/gm;
/** `[tool.ruff]` or `markers =` on a line of its own ends a value. */
const NEXT = /\n[ \t]*(?:\[|\w[\w.-]*[ \t]*=)/g;

/** What stands behind each `key =`, in the form of TOML or of an INI file. */
function valuesOf(text: string, key: string): string[] {
  const values: string[] = [];
  let end = 0;
  for (const m of text.matchAll(new RegExp(`\\b${key}["']?[ \\t]*=`, 'g'))) {
    if (m.index < end) continue;
    NEXT.lastIndex = m.index + m[0].length;
    end = NEXT.exec(text)?.index ?? text.length;
    values.push(text.slice(m.index + m[0].length, end).trim());
  }
  return values;
}
/** `a b`, `"a b"`, `["a", "b"]` */
const namesOf = (value: string) =>
  value.replace(/^\[|\][^\]]*$/g, '').match(/[^\s"',]+/g) ?? [];

const TEXT = `"[^"\\\\]*(?:\\\\[^][^"\\\\]*)*"|'[^']*'`;
const WORD = new RegExp(`(?:[^\\s"'\\\\]+|\\\\[^]|${TEXT})+`, 'g');
const bare = (word: string) =>
  word.replace(new RegExp(`${TEXT}|\\\\[^]`, 'g'), (s) =>
    s[0] === "'"
      ? s.slice(1, -1)
      : (s[0] === '"' ? s.slice(1, -1) : s).replace(/\\([^])/g, '$1')
  );
/** The words of a command: `-k "not slow"` has two. */
export const wordsIn = (text: string) => (text.match(WORD) ?? []).map(bare);

/** `-q -k "not a"`, and in TOML also `"-q"` or `["-k", "not a"]`. */
function optionsOf(value: string): string[] {
  if (value.startsWith('['))
    return (value.match(new RegExp(TEXT, 'g')) ?? []).map(bare);
  const long = /^("""|''')([^]*)\1$/.exec(value);
  if (long) return wordsIn(long[2]);
  return new RegExp(`^(?:${TEXT})$`).test(value)
    ? wordsIn(bare(value))
    : wordsIn(value);
}

/** The words of `not a and not b` and of `not (a or b)`: a test with one of
 * them is left out. Null for any other question. */
function leftOutBy(question: string): string[] | null {
  const plain = question.trim().replace(/\s+/g, ' ');
  if (plain === '') return [];
  if (plain.length > 10_000) return null;
  return /^not [^\s()]+(?: and not [^\s()]+)*$/.test(plain) ||
    /^not ?\( ?[^\s()]+(?: or [^\s()]+)* ?\)$/.test(plain)
    ? plain.split(/[\s()]+/).filter((w) => !/^(?:not|and|or)?$/.test(w))
    : null;
}

/** What settings or a command say. */
const nothingLeftOut = () => ({
  /** It has an option whose effect is not known. */
  isOpen: false,
  marks: [] as string[],
  /** By `-k`, in small letters. */
  words: [] as string[],
  ignored: [] as string[],
  deselected: [] as string[],
  /** Where it takes tests from, also as `test_a.py::test_b`; all without one. */
  paths: [] as string[],
  /** The names of files with tests; all without one. */
  names: [] as string[],
});
type Rules = ReturnType<typeof nothingLeftOut>;

function readPytest(words: readonly string[], known: ReadonlySet<string>) {
  const found = nothingLeftOut();
  for (let i = 0; i < words.length;) {
    const word = words[i++];
    if (!word.startsWith('-')) {
      if (HIDDEN.test(word)) found.isOpen = true;
      else found.paths.push(word);
      continue;
    }
    // `--ignore=a`, `-q`, `-xk a`, `-n4`
    const long = /^--([\w-]+)(?:=([^]*))?$/.exec(word);
    const short = /^-[vqslx]*(?:([kmnoprW])([^]*))?$/.exec(word);
    const name = long?.[1] ?? short?.[1];
    if ((short && !name) || (name && FLAGS.has(name)) || known.has(`--${name}`))
      continue;
    const isNext = i < words.length && !words[i].startsWith('-');
    const value =
      (long ? long[2] : short?.[2] || undefined) ??
      (isNext ? words[i++] : undefined);
    if (name && VALUES.has(name)) continue;
    const asked = /^[km]$/.test(name ?? '') ? leftOutBy(value ?? '-') : [];
    if (!name || value === undefined || HIDDEN.test(value) || !asked)
      found.isOpen = true;
    else if (name === 'm' || name === 'k') {
      found.marks.push(...asked);
      if (name === 'k') found.words.push(...asked.map((w) => w.toLowerCase()));
    } else if (name === 'ignore' || name === 'ignore-glob')
      found.ignored.push(value);
    else if (name === 'deselect')
      // `test_a.py::test_b[1]` leaves out one of its values.
      found.deselected.push(value.replace(/^(?:\.?\/)+|\[.*$/g, ''));
    else if (name === 'o' || name === 'override-ini')
      found.isOpen ||= CHOOSES.test(value);
    else if (name !== 'p' || RUNS_ASYNC.test(value)) found.isOpen = true;
  }
  return found;
}
/** What only Django's runner knows and leaves no test out, the second with a
 * value: `--parallel 4`. */
const DJANGO_FLAG =
  /^(?:-[rd]|--(?:no-?input|keepdb|reverse|debug-(?:mode|sql)|pdb|timing|traceback|(?:no|force)-color|skip-checks|no-faulthandler))$/;
const DJANGO_VALUE =
  /^(?:-v\d?|--(?:verbosity|settings|pythonpath|durations|parallel|shuffle)(?:=.*)?)$/;
/** `chat.tests.ChatTest`: a module, or a class or a test in one. */
function modulesOf(place: string): string[] {
  const parts = place.split('.');
  return [0, 1, 2]
    .map((n) => parts.length - n)
    .filter((end) => end > 0)
    .map((end) =>
      [`${parts.slice(0, end).join('/')}.py`, ...parts.slice(end)].join('::')
    );
}
/** `discover -s tests -p "test_*.py"`, `tests.test_ask` */
function readUnittest(words: readonly string[], isDjango = false) {
  const found = nothingLeftOut();
  const [isDiscover, rest] =
    words[0] === 'discover' && !isDjango
      ? [true, words.slice(1)]
      : [false, words];
  const places: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (isDjango && DJANGO_FLAG.test(word)) continue;
    if (isDjango && DJANGO_VALUE.test(word)) {
      if (/[a-z]$/.test(word) && !word.includes('=') && !/^-/.test(rest[i + 1]))
        i++;
      continue;
    }
    if (
      /^-(?:[vqfbc]+|-(?:verbose|quiet|failfast|buffer|catch|locals))$/.test(
        word
      )
    )
      continue;
    const option =
      /^(?:-([spt])|--(start-directory|pattern|top-level-directory|durations)=?)(.*)$/.exec(
        word
      );
    const value = option ? option[3] || rest[++i] : word;
    if (value === undefined || HIDDEN.test(value) || value.startsWith('-'))
      found.isOpen = true;
    else if (!option) places.push(value);
    else if ((option[1] ?? option[2]).startsWith('s')) found.paths.push(value);
    else if ((option[1] ?? option[2]).startsWith('p')) found.names.push(value);
  }
  if (isDiscover) {
    found.paths.push(...places.slice(0, 1));
    found.names.push(...places.slice(1, 2));
  } else
    for (const place of places) {
      const isPath = /\/|\.py$|^\.+$/.test(place);
      found.paths.push(...(isPath ? [place] : modulesOf(place)));
      if (!isDjango) continue;
      // It takes a folder, by its path or as a package, and no path of a file.
      if (!isPath) found.paths.push(place.replaceAll('.', '/'));
      found.isOpen ||= place.endsWith('.py');
    }
  return found;
}

/** Whether `tests/live`, `*_live.py` or `live*` may be a file or a folder
 * above it. The folder in which pytest starts is not known, and its `*` stands
 * for more than one folder too. */
function mayBe(pattern: string, file: string): boolean {
  if (/[?[]/.test(pattern)) return true;
  const own = `/${file}/`;
  let at = 0;
  for (const part of `/${pattern.replace(/^(?:\.?\/)+|\/+$/g, '')}/`.split(
    '*'
  )) {
    const found = own.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return true;
}
/** Whether a path is a file or a folder above it. */
const isAbove = (own: string, file: string) =>
  own === '.' ||
  (/[^\w./-]/.test(own)
    ? [own, `${own}/**`].some((p) => globFits(p, file) === true)
    : file === own || file.startsWith(`${own}/`));
const isBelow = (file: string, folder: string) =>
  folder === '.' || file.startsWith(`${folder}/`);
/** `tests/test_a.py::TestA::test_b[1]` → the path, and `TestA::test_b`. */
function placeOf(folder: string, given: string) {
  const [own, ...names] = given.split('::');
  return {
    path: /^[/~]/.test(own)
      ? own
      : path.posix.join(folder, own).replace(/(?<=.)\/+$/, ''),
    names: names.join('::').replace(/\[.*$/, ''),
  };
}

/** The rules of a settings file, or of a command, for the files below `folder`. */
function rulesOf(folder: string, found: Rules) {
  const { marks, words, ignored, deselected, paths, names } = found;
  const lists = [marks, words, ignored, deselected, paths, names];
  if (lists.some((list) => list.length > MAX_NAMES)) {
    found.isOpen = true;
    for (const list of lists) list.length = 0;
  }
  return { ...found, folder, places: paths.map((p) => placeOf(folder, p)) };
}
function readSettings(
  { file, text }: { file: string; text: string },
  known: ReadonlySet<string>
) {
  const plain = text.replace(COMMENT, '');
  const listOf = (key: string) => valuesOf(plain, key).flatMap(namesOf);
  const found = readPytest(
    valuesOf(plain, 'addopts').flatMap(optionsOf),
    known
  );
  if (found.paths.length === 0) found.paths = listOf('testpaths');
  found.ignored = found.ignored.concat(listOf('norecursedirs'));
  found.names = listOf('python_files');
  return rulesOf(path.posix.dirname(file), found);
}

/** For each test file: what a command leaves out of it, or without one what the
 * settings in its folder and above do. */
export function settingsLeaveOut({
  texts,
  unread,
  known = new Set(),
}: {
  /** `pyproject.toml`, `pytest.ini`, … */
  texts: readonly { file: string; text: string }[];
  unread: readonly string[];
  /** The options that the project adds itself. What they do stands in a hook,
   * which is read too. */
  known?: ReadonlySet<string>;
}): (file: string, run?: TestRun) => BySettings {
  const all = texts.map((t) => readSettings(t, known));
  const commands = new Map<TestRun, ReturnType<typeof rulesOf>>();
  const readRun = (run: TestRun) => {
    const { isUnittest, dir, words } = run;
    const own =
      commands.get(run) ??
      rulesOf(
        dir || '.',
        isUnittest
          ? readUnittest(words, run.isDjango)
          : readPytest(words, known)
      );
    own.isOpen ||= dir === null;
    commands.set(run, own);
    return own;
  };
  return (file, run) => {
    const settings = run?.isUnittest
      ? []
      : all.filter((s) => isBelow(file, s.folder));
    const own = run && readRun(run);
    const rules = own ? [...settings, own] : settings;
    const base = path.posix.basename(file);
    const takes = (names: readonly string[]) =>
      names.some((p) => globFits(p, base) === true);
    const named = rules.filter((s) => s.names.length > 0);
    /** The paths in the command go before those in the settings. */
    const given = own?.places.filter((p) => isAbove(p.path, file)) ?? [];
    const isTaken = own?.places.length
      ? given.length > 0
      : (!own || isBelow(file, own.folder)) &&
        settings.every(
          (s) =>
            s.places.length === 0 || s.places.some((p) => isAbove(p.path, file))
        );
    const words = rules.flatMap((s) => s.words);
    const deselected = rules.flatMap((s) => s.deselected);
    return {
      marks: new Set(rules.flatMap((s) => s.marks)),
      isOut:
        !isTaken ||
        (!run?.isUnittest &&
          unread.some((s) => isBelow(file, path.posix.dirname(s)))) ||
        rules.some((s) => s.isOpen || s.ignored.some((p) => mayBe(p, file))) ||
        (!given.some((p) => p.path === file) &&
          !(named.length > 0
            ? named.every((s) => takes(s.names))
            : takes(
                run?.isUnittest ? ['test*.py'] : ['test_*.py', '*_test.py']
              ))),
      isTestOut: (names) => {
        const name = names.join('::');
        const id = `/${file}::${name}`;
        const lower = id.toLowerCase();
        return (
          words.some((w) => lower.includes(w)) ||
          deselected.some((d) => id.includes(`/${d}`)) ||
          (given.length > 0 &&
            !given.some(
              (p) => !p.names || `${name}::`.startsWith(`${p.names}::`)
            ))
        );
      },
    };
  };
}
