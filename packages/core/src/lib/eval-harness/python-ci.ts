/**
 * What the shell text of a CI step does for Python tests: runs them, surely
 * does not, or cannot be told. Only commands on a fixed list are "surely not",
 * so a `make test` never turns into a missing gate. Pure.
 */
import { aliasCalls, type Manifest, scriptOf } from './package-scripts';

type Kind = 'pytest' | 'unittest' | 'other' | 'unknown';
/** What each script of `npm test` and the like does; null when that cannot be
 * told. */
type Scripts = (command: string) => readonly Kind[] | null;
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

function kindOf(command: string, scripts: Scripts): Kind {
  let c = bareCommand(command);
  if (c === '') return 'other';
  if (c === null) return 'unknown';
  c = c.replace(/^python[\d.]* -m /, '-m ').replace(/^pip3 /, 'pip ');
  c = c.replace(/^(?:-m )?coverage run (?:-\S+ )*?-m /, '-m ');
  const runner = /^(?:(?:-m )?(pytest|py\.test)|-m unittest)(?: |$)/.exec(c);
  if (runner && RUNS_NOTHING.test(c)) return 'other';
  if (runner) return runner[1] ? 'pytest' : 'unittest';
  c = c.replace(/^-m /, '');
  if (isHarmless(c)) return 'other';
  const [word, next = ''] = c.split(' ');
  if (word === 'node' && next === '--test') return 'other';
  if (!MANAGERS.has(word)) return 'unknown';
  return overall(scripts(c) ?? ['unknown']);
}

/** What several commands do together. */
const overall = (kinds: readonly Kind[]): Kind =>
  kinds.includes('unknown') ? 'unknown' : (kinds.find(isTests) ?? 'other');

/** Shell forms in which a command need not run, or its failure may be lost:
 * groups, functions, conditions, loops, an early end, `set +e`. */
const NOT_PLAIN =
  /[(){}]|(?:^|[\s;&|])(?:if|for|while|until|case|function|exit|return|exec|trap|false)(?![\w-])|(?:^|\s)set\s[^\n;&|]{0,99}\+(?:\w*e|o\s+errexit)/;
/** `[ … ] && pytest`: a condition before a command. */
const CONDITION = /^\s*(?:\[|!|test\s)/;

/** The commands of a step, each with what `read` says it does. One counts only
 * where its failure surely stops the step: a plain command on its own line, or
 * in the `&&` list that ends the step. Text over several lines (a heredoc, an
 * open quote) cannot be told. `stops` is false for a package script, which goes
 * on after a failed command. */
export function commandsOf<K extends string>({
  text,
  read,
  stops = true,
}: {
  text: string;
  /** `moved`: after a `cd` in the same step. */
  read: (command: string, moved: boolean) => K;
  stops?: boolean;
}): { kind: K | 'unknown'; counts: boolean }[] {
  const plain = text
    .replace(/\\\r?\n/g, ' ')
    .replace(/\$\{\{[^}]{0,500}\}\}|\$\{\w{1,99}\}/g, 'EXPR')
    .replace(/"[^"\n]*"|'[^'\n]*'/g, (s) =>
      s[0] === '"' && /\$\(|`/.test(s) ? '$(' : 'TEXT'
    )
    .replace(/(^|\s)#[^\n]*/g, '$1')
    .replace(/(&&|\|)(?:[ \t]{0,9}\r?\n){1,9}/g, '$1 ');
  if (/["']|<</.test(plain)) return [{ kind: 'unknown', counts: false }];
  const isPlain = !NOT_PLAIN.test(plain);
  const moved = /(?:^|[\s;&|(])(?:cd|pushd)\s/.test(plain);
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
      .map((part) => ({ kind: read(part, moved), counts }));
  });
}

/** One kind per command of a step; tests that do not count cannot be told. */
function stepKinds(text: string, scripts: Scripts, stops = true): Kind[] {
  return commandsOf<Kind>({
    text,
    // After a `cd`, `npm test` may run another package's script.
    read: (command, moved) => kindOf(command, moved ? () => null : scripts),
    stops,
  }).map(({ kind, counts }) => (!counts && isTests(kind) ? 'unknown' : kind));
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
  const done = new Map<string, Kind>();
  const read = (text: string) => {
    const kind = done.get(text) ?? overall(stepKinds(text, () => null, false));
    done.set(text, kind);
    return kind;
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
        : [`pre${name}`, name, `post${name}`].map((n) => scriptOf(own, n));
    });
    return found.length === 0 || found.includes(null)
      ? null
      : found.flatMap((f) => f ?? []).flatMap((t) => (t ? [read(t)] : []));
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
}): { runs: 'pytest' | 'unittest' | null; understood: boolean } {
  const kinds = stepKinds(run, scriptsIn({ dir, manifests }));
  const runs = kinds.includes('pytest')
    ? 'pytest'
    : kinds.includes('unittest')
      ? 'unittest'
      : null;
  return {
    runs,
    // A doctest is in the file itself, not in a test that reaches it.
    understood: !kinds.includes('unknown') && !/--doctest/.test(run),
  };
}
