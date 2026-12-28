/**
 * `package.json` scripts as the control joins read them (plan E2b, E2c): one
 * level of `npm|pnpm|yarn [run] <name>` aliases, the entry file a `tsx` or
 * `node` command runs, and the `.sh` files a script calls. Pure: callers pass
 * the manifests and texts.
 */
import path from 'node:path';

export interface Manifest {
  /** Repo-relative folder of the `package.json` ('' for the root). */
  dir: string;
  /** The `name` field, which `--filter <name>` selects. */
  name?: string;
  scripts: Record<string, string>;
  /** The packages it lists as dependencies of any kind. */
  packages?: readonly string[];
}

/** A JavaScript or TypeScript file. */
export const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const SEPARATORS = new Set(['&&', '||', ';', '|']);

/** A repo-relative path for `file` under `dir`, or null above the root. */
function under(dir: string, file: string): string | null {
  const joined = path.posix.normalize(path.posix.join(dir, file));
  return joined.startsWith('../') ? null : joined;
}

const MANAGERS = new Set(['npm', 'pnpm', 'yarn']);
/** Flags that take the next word as their value: a package, or its folder. */
const PACKAGE_FLAGS = new Set(['--filter', '-F', '--workspace', 'workspace']);
const FOLDER_FLAGS = new Set(['-C', '--dir', '--prefix', '--cwd']);
const ALL_FLAGS = new Set([
  ...['-r', '--recursive', '-ws', '--workspaces', 'workspaces'],
]);
/** Words before the name of a script that say nothing about its place. */
const RUNS = new Set(['run', 'run-script', 'foreach']);
/** Package-manager commands that are not scripts. */
const BUILTINS = new Set(['exec', 'dlx', 'install', 'i', 'ci', 'add', 'x']);
const NAME = /^[A-Za-z][\w:.-]*$/;
/** No path of a real repository is longer. */
const MAX_PATH = 1_000;
/** So many words of one command are read. */
const MAX_WORDS = 50;

/** A package script that a text runs. */
export interface AliasCall {
  name: string;
  /** The package that `--filter`, `-F` or `-w` selects. */
  filter: string | null;
  /** In every package that has it (`-r`, `--workspaces`). */
  isAll?: true;
  /** Where it runs, from the folder of the text (`cd`, `-C`, `--prefix`); null
   * when a variable gives it. */
  folder?: string | null;
}

/** The folder after `cd to`; null when it is not known. */
const goTo = (from: string | null, to: string | undefined) =>
  from === null || !to || /^[/~-]|\$/.test(to) || from.length > MAX_PATH
    ? null
    : path.posix.normalize(path.posix.join(from, to));

/** The scripts `text` runs with `npm|pnpm|yarn [flags] [run] <name>`, in
 * order, each with the place it runs in. */
export function aliasCalls(text: string): AliasCall[] {
  const words = text
    .replace(/["']/g, '')
    .replace(
      /(?:\$\{\{ {0,9}github\.workspace {0,9}\}\}|\$\{?GITHUB_WORKSPACE\}?)\/?/g,
      './'
    )
    .replace(/\$\{\{[^{}\n]{0,80}\}\}/g, '$X')
    .replace(/\\\r?\n/g, ' ')
    .replace(/\n/g, ' ; ')
    .replace(/(&&|\|\||[;|()])/g, ' $1 ')
    .split(/\s+/);
  const calls: AliasCall[] = [];
  let here: string | null = '.';
  const outer: (string | null)[] = [];
  words.forEach((word, i) => {
    if (word === 'cd') here = goTo(here, words[i + 1]);
    if (word === '(') outer.push(here);
    if (word === ')' && outer.length > 0) here = outer.pop() ?? null;
    if (!MANAGERS.has(word)) return;
    let name: string | null = null;
    let filter: string | null = null;
    let isAll = false;
    let isRun = false;
    let folder = here;
    for (let j = i + 1; j < Math.min(words.length, i + MAX_WORDS); j += 1) {
      const [flag, value] = /^-.*?=/.test(words[j])
        ? words[j].split(/=(.*)/)
        : [words[j]];
      if (SEPARATORS.has(flag) || /^(?:--|[()])$/.test(flag)) break;
      // What follows the name goes to the script, but npm reads its own flags.
      if (name && word !== 'npm') break;
      const isPackage =
        PACKAGE_FLAGS.has(flag) || (flag === '-w' && word === 'npm');
      if (isPackage || FOLDER_FLAGS.has(flag)) {
        const given = value ?? words[(j += 1)];
        if (isPackage) filter = given ?? null;
        else folder = goTo(here, given);
      } else if (ALL_FLAGS.has(flag)) isAll = true;
      else if (!name && RUNS.has(flag)) isRun = true;
      else if (!name && !flag.startsWith('-')) {
        if (!NAME.test(flag) || (!isRun && BUILTINS.has(flag))) break;
        name = flag;
      }
    }
    if (name)
      calls.push({
        name,
        filter,
        ...(isAll && { isAll }),
        ...(folder !== '.' && { folder }),
      });
  });
  return calls;
}

/** The script names `text` runs, in order, without repeats. */
export const aliasNames = (text: string) => [
  ...new Set(aliasCalls(text).map((c) => c.name)),
];

/** `text`, then the text of each script it names (its package, then the
 * root), one level deep. The package a `--filter <pkg>` selects is not
 * looked up: its own `package.json`, which the walk lists, yields that
 * script's controls once. */
export function expandAlias({
  manifests,
  dir,
  text,
}: {
  manifests: readonly Manifest[];
  dir: string;
  text: string;
}): string {
  const own = manifests.find((m) => m.dir === dir)?.scripts ?? {};
  const root = manifests.find((m) => m.dir === '')?.scripts ?? {};
  const names = aliasNames(text);
  const found = names.flatMap((n) => own[n] ?? root[n] ?? []);
  return [text, ...found].join('\n');
}

/** The folder of the nearest `package.json` above `file`. */
export const packageOf = (manifests: readonly Manifest[], file: string) =>
  manifests
    .map((m) => m.dir)
    .filter((d) => d === '' || file.startsWith(`${d}/`))
    .sort((a, b) => b.length - a.length)[0] ?? '';

/** Whether a variable gives the folder or the package of a call. */
export const isPlaceUnknown = ({ filter, folder }: AliasCall, dir: string) =>
  dir.includes('$') || folder === null || !!filter?.includes('$');

/** The packages whose script a call in the folder `dir` runs. npm ends with an
 * error where there is no such script. */
export function packagesRun({
  manifests,
  dir,
  call,
}: {
  manifests: readonly Manifest[];
  dir: string;
  call: AliasCall;
}): Manifest[] {
  const { name, filter, isAll, folder } = call;
  if (isPlaceUnknown(call, dir)) return [];
  const having = manifests.filter((m) => Object.hasOwn(m.scripts, name));
  const inner = having.filter((m) => m.dir !== '');
  if (filter !== null) {
    const place = path.posix.normalize(filter);
    const named = manifests.filter((m) => m.name === filter || m.dir === place);
    // `./packages/*`, `app...`: a pattern for some of them.
    if (named.length === 0 && /[*!{[]|\.\.\./.test(filter)) return inner;
    return having.filter((m) => named.includes(m));
  }
  // The root is not one of the workspaces.
  if (isAll) return inner.length > 0 ? inner : having;
  const at = under(dir, folder ?? '');
  const own = at === null ? null : packageOf(manifests, `${at}/x`);
  return having.filter((m) => m.dir === own);
}

/** The first code file a `tsx` or `node` command in `text` runs; null for a
 * glob or when there is none. */
export function entryFile({
  dir,
  text,
}: {
  dir: string;
  text: string;
}): string | null {
  const tokens = text.split(/\s+/);
  const start = tokens.findIndex((t) => t === 'tsx' || t === 'node');
  if (start < 0) return null;
  for (const token of tokens.slice(start + 1)) {
    if (SEPARATORS.has(token)) return null;
    if (token.startsWith('-') || !CODE_FILE.test(token)) continue;
    return token.includes('*') ? null : under(dir, token);
  }
  return null;
}

/** A script, or a shell file with its path in `from`. */
export interface ScriptText {
  text: string;
  from?: string;
}

/** A path without a variable at its start: `$ROOT/a.ts` is `a.ts`. */
const withoutVariable = (word: string) =>
  word.startsWith('$') ? word.slice(word.indexOf('/') + 1) : word;

/** The commands of a script, without its comment lines; `$(dirname "$0")` and
 * `${{ … }}` count as a variable. */
const linesOf = (text: string): string[] =>
  text
    .replace(/\$\(dirname [^()\n]{0,80}\)|\$\{\{[^{}\n]{0,80}\}\}/g, '$HERE')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
    .replace(/\\\r?\n/g, ' ')
    .split(/[\n;|&]+/);

/** `--ignore`, `--exclude-dir` and the like: the next word is left out. */
const LEAVES_OUT =
  /^--(?:ignore|exclude)d?-?(?:path|pattern|dir|file|glob|from)?s?$/i;

/** The commands of a script as words, without what they leave out. */
const commandsOf = (text: string): string[][] =>
  linesOf(text).map((command) =>
    command
      .split(/[\s"'`()=<>]+/)
      .filter(Boolean)
      .filter(
        (word, i, all) =>
          !LEAVES_OUT.test(word) && !(i > 0 && LEAVES_OUT.test(all[i - 1]))
      )
  );

/** The words of a script, without its comment lines. */
export const wordsOf = (text: string) => commandsOf(text).flat();

const PROGRAM = /(?:^|\/)(?:node|tsx|ts-node|bun|deno)(?:@[^/]*)?$/;

/** The words of the commands that run a JavaScript or TypeScript program. */
export const programWords = (text: string) =>
  commandsOf(text)
    .filter((words) => words.some((w) => PROGRAM.test(w)))
    .flat();

/** How many folders of `cd` a script is read with. */
const MAX_FOLDERS = 20;

/** The folders a path in a script may start from: that of its package, that of
 * the shell file and the root, and each folder it goes to with `cd`. */
function foldersOf({ dir, text, from }: ScriptText & { dir: string }) {
  const own = from === undefined ? [dir] : [dir, path.posix.dirname(from), ''];
  const targets = commandsOf(text).flatMap((words) => {
    const at = words.indexOf('cd');
    return at >= 0 && words[at + 1] ? [withoutVariable(words[at + 1])] : [];
  });
  const gone = [...new Set(targets)]
    .slice(0, MAX_FOLDERS)
    .flatMap((to) => own.map((folder) => under(folder, to)));
  return [...new Set([...own, ...gone])].filter((f) => f !== null);
}

const inFolders = (folders: readonly string[], files: readonly string[]) => {
  const paths = [...new Set(files)].flatMap((file) =>
    folders.map((folder) => under(folder, file))
  );
  return [...new Set(paths)].filter((f) => f !== null).sort();
};

const SHELLS = new Set(['bash', 'sh', 'source', '.']);
/** What may stand before a command: words of the shell, and programs that run
 * the command after them. */
const BEFORE = new Set(
  (
    'then do else elif if while until ! { time sudo env exec command nohup nice ' +
    'xvfb-run cross-env dotenv npx npm pnpm yarn dlx'
  ).split(' ')
);

/** The `.sh` file that a command runs, or null when it only names one. */
function shellRun(command: string): string | null {
  const words = command
    // `a) bash x.sh` in a `case`, `run() { bash x.sh`.
    .replace(/^\s*(?:[^\s()]*|[\w-]+\()\)\s/, ' ')
    // `X="a b"`, unless a command in it gives the value.
    .replace(/(^|\s)\w+=(?:"[^"$`]*"|'[^']*')/g, ' ')
    .replace(/["']/g, '')
    .split(/[\s`()<>]+/)
    .filter(Boolean);
  for (let i = 0; ;) {
    while (BEFORE.has(words[i]) || /^(?:-|\w+=)/.test(words[i] ?? '')) i += 1;
    const word = words[i] ?? '';
    if (!SHELLS.has(word.slice(word.lastIndexOf('/') + 1)))
      return word.endsWith('.sh') ? word : null;
    i += 1;
    for (; /^[-+]/.test(words[i] ?? ''); i += 1) {
      if (/^-\w*n/.test(words[i]) || words[i + 1] === 'noexec') return null;
      // `-c`: a command follows.
      if (/^-\w*c$/.test(words[i])) break;
      if (/^[-+]\w*o$/i.test(words[i])) i += 1;
    }
    if (!/^-/.test(words[i] ?? '')) {
      const file = words[i] ?? '';
      return file.endsWith('.sh') ? file : null;
    }
  }
}

/** The `.sh` files a script runs, by itself or with `bash`, `sh` or `source`,
 * wherever they may be, sorted. */
export function shellFiles(script: ScriptText & { dir: string }): string[] {
  const files = linesOf(script.text).flatMap((command) => {
    const file = shellRun(command);
    return file ? [withoutVariable(file)] : [];
  });
  return inFolders(foldersOf(script), files);
}

/** The code files a script names in its `words`, wherever they may be. A
 * leading `$VAR/` stands for one of the folders. */
export function codeFiles({
  words = wordsOf,
  ...script
}: ScriptText & {
  dir: string;
  words?: (text: string) => string[];
}): string[] {
  const files = words(script.text)
    .map(withoutVariable)
    .filter((w) => CODE_FILE.test(w) && !w.includes('*'));
  return inFolders([...new Set([...foldersOf(script), ''])], files);
}

/** A script with one alias level, and the `.sh` files it calls, also through
 * each other (`shellTexts`, read by the caller). */
export function scriptParts({
  manifests,
  dir,
  text,
  shellTexts,
}: {
  manifests: readonly Manifest[];
  dir: string;
  text: string;
  shellTexts: ReadonlyMap<string, string>;
}): ScriptText[] {
  const parts: ScriptText[] = [{ text: expandAlias({ manifests, dir, text }) }];
  const seen = new Set<string>();
  // The list grows while it is read.
  for (const part of parts)
    for (const file of shellFiles({ dir, ...part })) {
      const own = shellTexts.get(file);
      if (own === undefined || seen.has(file)) continue;
      seen.add(file);
      parts.push({ text: own, from: file });
    }
  return parts;
}
