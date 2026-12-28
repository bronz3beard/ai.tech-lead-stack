/**
 * What the shell text of a CI step does for Python tests: runs them, surely
 * does not, or cannot be told. Only commands on a fixed list are "surely not",
 * so a `make test` never turns into a missing gate. Pure.
 */
import path from 'node:path';

import { aliasCalls, type Manifest, scriptOf } from './package-scripts';
import { type TestRun, wordsIn } from './python-settings';

type Kind = 'pytest' | 'unittest' | 'other' | 'unknown';
/** What a command or a script does, with the tests that it runs. */
interface Does {
  kind: Kind;
  runs: readonly TestRun[];
}
const does = (kind: Kind): Does => ({ kind, runs: [] });
/** What each script of `npm test` and the like does; null when that cannot be
 * told. */
type Scripts = (command: string) => readonly Does[] | null;
const isTests = (k: Kind) => k === 'pytest' || k === 'unittest';

/** Commands that run no Python test. */
const HARMLESS = new Set(
  [
    'cd echo printf export set mkdir cp mv rm ls cat touch chmod true exit git',
    'curl wget tar unzip sleep apt apt-get brew corepack',
    'ruff black isort flake8 mypy pyright pylint bandit',
    'jest vitest playwright cypress tsc eslint prettier markdownlint next vite',
  ]
    .join(' ')
    .split(' ')
);
/** `pip install`, `npm ci`: tools that also run other things. */
const INSTALLS = new Map([
  ['pip', /^(?:install|check|list|freeze)$/],
  ['uv', /^(?:sync|pip|venv|lock|python)$/],
  ['poetry', /^(?:install|check|lock|config|self)$/],
  ['pipenv', /^(?:install|sync)$/],
  ['pdm', /^(?:install|sync)$/],
  ['npm', /^(?:ci|i|install|audit)$/],
  ['pnpm', /^(?:i|install|audit)$/],
  ['yarn', /^(?:install)$/],
]);
/** `uv run pytest`: a launcher, then the command itself. */
const LAUNCHERS = /^(?:(?:uv|poetry|pipenv|pdm|rye|hatch) run|npx|pnpm exec) /;
const MANAGERS = new Set(['npm', 'pnpm', 'yarn']);
/** `pytest` that lists tests or prints help runs none. */
const RUNS_NOTHING = /\s(?:--version|--help|-h|--collect-only|--co)\b/;

/** A command without its settings (`A=b`) and launcher (`uv run`, `sudo`); null
 * when the shell runs another one first: `echo $(pytest)`. */
export function bareCommand(command: string): string | null {
  const c = command
    .trim()
    .replace(/^(?:\w+=\S*\s+)+/, '')
    .replace(/\s+/g, ' ');
  if (/\$\(|`/.test(c)) return null;
  return `${c} `
    .replace(LAUNCHERS, '')
    .replace(/^(?:sudo|time) /, '')
    .trim();
}
/** Whether a bare command surely runs no Python test. */
export function isHarmless(command: string): boolean {
  const [word, next = ''] = command.split(' ', 2);
  return HARMLESS.has(word) || (INSTALLS.get(word)?.test(next) ?? false);
}

function readCommand({
  command,
  words,
  dir,
  scripts,
}: {
  command: string;
  /** The same with the texts of its strings. */
  words: readonly string[];
  /** Null when it is not known. */
  dir: string | null;
  scripts: Scripts;
}): Does {
  let c = bareCommand(command);
  if (c === '') return does('other');
  if (c === null) return does('unknown');
  c = c.replace(/^python[\d.]* -m /, '-m ').replace(/^pip3 /, 'pip ');
  c = c.replace(/^(?:-m )?coverage run (?:-\S+ )*?(?=-m |manage\.py )/, '');
  const runner =
    /^(?:(?:-m )?(pytest|py\.test)|-m unittest|(?:python[\d.]* )?(?:\.\/)?(manage\.py) test)(?: |$)/.exec(
      c
    );
  if (runner && RUNS_NOTHING.test(c)) return does('other');
  if (runner) {
    const count = c.split(' ').length - runner[0].trim().split(' ').length;
    const own = words.slice(words.length - count);
    const set = words.find((w) => w.startsWith(`${OPTIONS}=`));
    const more = wordsIn(set?.slice(OPTIONS.length + 1) ?? '');
    const isUnittest = !runner[1];
    const isDjango = !!runner[2];
    return {
      kind: isUnittest ? 'unittest' : 'pytest',
      runs: [
        {
          isUnittest,
          isDjango,
          dir,
          words: isUnittest ? own : [...more, ...own],
        },
      ],
    };
  }
  c = c.replace(/^-m /, '');
  if (isHarmless(c)) return does('other');
  const [word, next = ''] = c.split(' ');
  if (word === 'node' && next === '--test') return does('other');
  if (!MANAGERS.has(word)) return does('unknown');
  return overall(scripts(c) ?? [does('unknown')]);
}
/** Where the shell or a file may set options for pytest. */
const OPTIONS = 'PYTEST_ADDOPTS';

/** What several commands do together. */
const overall = (all: readonly Does[]): Does => ({
  kind: all.some((d) => d.kind === 'unknown')
    ? 'unknown'
    : (all.find((d) => isTests(d.kind))?.kind ?? 'other'),
  runs: all.flatMap((d) => d.runs),
});

/** Shell forms in which a command need not run, or its failure may be lost:
 * groups, functions, conditions, loops, an early end, `set +e`. */
const NOT_PLAIN =
  /[(){}]|(?:^|[\s;&|])(?:if|for|while|until|case|function|exit|return|exec|trap|false)(?![\w-])|(?:^|\s)set\s[^\n;&|]{0,99}\+(?:\w*e|o\s+errexit)/;
/** Stands around the number of a string, in the place of its text. */
const MARK = '\u0001';
const TEXTS = new RegExp(`${MARK}(\\d+)${MARK}`, 'g');
/** `[ … ] && pytest`: a condition before a command. */
const CONDITION = /^\s*(?:\[|!|test\s)/;

/** The commands of a step, each with what `read` says it does. One counts only
 * where its failure surely stops the step: a plain command on its own line, or
 * in the `&&` list that ends the step. Text over several lines (a heredoc, an
 * open quote) cannot be told. `stops` is false for a package script, which goes
 * on after a failed command. */
export function commandsOf<K>({
  text,
  read,
  stops = true,
}: {
  text: string;
  /** `moved`: after a `cd` in the same step. `words` are those of the command,
   * with the texts of its strings, which it has as `TEXT`. */
  read: (command: string, moved: boolean, words: readonly string[]) => K;
  stops?: boolean;
}): { kind: K | 'unknown'; counts: boolean }[] {
  const texts: string[] = [];
  const plain = text
    .replaceAll(MARK, ' ')
    .replace(/\\\r?\n/g, ' ')
    .replace(/\$\{\{[^}]{0,500}\}\}|\$\{\w{1,99}\}/g, 'EXPR')
    .replace(/"[^"\n]*"|'[^'\n]*'/g, (s) =>
      s[0] === '"' && /\$\(|`/.test(s)
        ? '$('
        : `${MARK}${texts.push(s.slice(1, -1)) - 1}${MARK}`
    )
    .replace(/(^|\s)#[^\n]*/g, '$1')
    .replace(/(&&|\|)(?:[ \t]{0,9}\r?\n){1,9}/g, '$1 ');
  if (/["']|<</.test(plain)) return [{ kind: 'unknown', counts: false }];
  const isPlain = !NOT_PLAIN.test(plain);
  const moved = /(?:^|[\s;&|(])(?:cd|pushd)\s/.test(plain);
  const withText = (word: string) =>
    word.replace(TEXTS, (_, i: string) => texts[Number(i)]);
  const lines = plain
    .replace(/\d?>{1,2}\s?(?:&\d|[^\s;&|]+)/g, ' ')
    .split(/[\r\n;]+/)
    .filter((line) => line.trim() !== '');
  return lines.flatMap((line, i) => {
    const parts = line.split(/(&&|\|\||[|&])/);
    const isLast = i === lines.length - 1;
    const counts =
      isPlain &&
      (isLast || (stops && !parts.includes('&&'))) &&
      !parts.some((p) => /^(?:\|\|?|&)$/.test(p) || CONDITION.test(p));
    return parts
      .filter((_, j) => j % 2 === 0)
      .map((part) => {
        const words = part.trim().split(/\s+/).map(withText);
        return {
          kind: read(part.replace(TEXTS, 'TEXT'), moved, words),
          counts,
        };
      });
  });
}

/** A folder with a longer name is not followed. */
const MAX_PATH = 1_000;

/** What the commands of a step do; tests that do not count cannot be told. */
function stepDoes({
  text,
  dir,
  scripts,
  stops = true,
}: {
  text: string;
  dir: string;
  scripts: Scripts;
  stops?: boolean;
}): Does[] {
  /** The folder of the next command. */
  let at: string | null = dir;
  return commandsOf<Does>({
    text,
    read: (command, moved, words) => {
      const c = bareCommand(command);
      const [, to = '', ...more] = words;
      if (c && /^cd\b/.test(c))
        at =
          at === null ||
          !to ||
          more.length > 0 ||
          /^[-~/]|[$`]|EXPR/.test(to) ||
          at.length + to.length > MAX_PATH
            ? null
            : path.posix.join(at, to);
      // After a `cd`, `npm test` may run another package's script.
      const own = readCommand({
        command,
        words,
        dir: at,
        scripts: moved ? () => null : scripts,
      });
      if (own.runs.length === 0 && command.includes(OPTIONS)) at = null;
      return own;
    },
    stops,
  }).map(({ kind: own, counts }) =>
    own === 'unknown' || (!counts && isTests(own.kind)) ? does('unknown') : own
  );
}

/** Runs a script of every package, or of one that is not looked up. */
const OTHER_PACKAGE =
  / (?:-r|--recursive|-ws|--workspaces?|-w|--prefix|-C|--dir|--cwd)(?:[ =]|$)/;

/** The scripts a package-manager command runs, with `pre<name>` and
 * `post<name>`: from the folder's `package.json`, or the one `--filter`
 * selects. One for every package (`-r`) is not looked up. */
function scriptsIn({
  dir,
  manifests,
}: {
  dir: string;
  manifests: readonly Manifest[];
}): Scripts {
  // Read once, however often a step runs it.
  const done = new Map<string, Does>();
  const read = (own: string, text: string) => {
    const key = `${own}\n${text}`;
    const found =
      done.get(key) ??
      overall(stepDoes({ text, dir: own, scripts: () => null, stops: false }));
    done.set(key, found);
    return found;
  };
  return (command) => {
    if (OTHER_PACKAGE.test(command)) return null;
    const calls = aliasCalls(command);
    if (calls.some((c) => c.isAll || c.folder !== undefined)) return null;
    const found = calls.map(({ name, filter }) => {
      const own = manifests.find((m) =>
        filter === null ? m.dir === dir : m.name === filter || m.dir === filter
      );
      return scriptOf(own, name) === undefined
        ? null
        : [`pre${name}`, name, `post${name}`].flatMap((n) => {
            const text = scriptOf(own, n);
            return text ? [read(own!.dir, text)] : [];
          });
    });
    return found.length === 0 || found.includes(null)
      ? null
      : found.flatMap((f) => f ?? []);
  };
}

/** What a step run in `dir` does for Python tests. */
export function pythonStep({
  run,
  dir = '',
  manifests,
}: {
  run: string;
  dir?: string;
  manifests: readonly Manifest[];
}): {
  runs: 'pytest' | 'unittest' | null;
  understood: boolean;
  /** Each command that surely runs tests. */
  commands: readonly TestRun[];
} {
  const all = stepDoes({
    text: run,
    dir,
    scripts: scriptsIn({ dir, manifests }),
  });
  const kinds = all.map((d) => d.kind);
  const runs = kinds.includes('pytest')
    ? 'pytest'
    : kinds.includes('unittest')
      ? 'unittest'
      : null;
  return {
    runs,
    // A doctest is in the file itself, not in a test that reaches it.
    understood: !kinds.includes('unknown') && !/--doctest/.test(run),
    commands: all.flatMap((d) => (isTests(d.kind) ? d.runs : [])),
  };
}
