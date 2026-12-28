/**
 * `package.json` scripts as the control joins read them (plan E2b, E2c): one
 * level of `npm|pnpm|yarn [run] <name>` aliases, the files that `tsx`, `node`
 * and the like run, and the `.sh` files a script calls. Pure: callers pass the
 * manifests and texts.
 */
import path from 'node:path';

import {
  type AliasCall,
  type Command,
  commandsIn,
  programOf,
  RUNS_NO_OTHER,
  withPrograms,
} from './shell-commands';

export type { AliasCall } from './shell-commands';

export interface Manifest {
  /** Repo-relative folder of the `package.json` ('' for the root). */
  dir: string;
  /** The `name` field, which `--filter <name>` selects. */
  name?: string;
  scripts: Record<string, string>;
  /** The packages it lists as dependencies of any kind. */
  packages?: readonly string[];
  /** The place of those that have no version: `workspace:@acme/core@*`,
   * `npm:brain.js@2`, `file:../core`, `../core`. */
  places?: Readonly<Record<string, string>>;
  /** What others import from it → the one file that this stands for:
   * `@acme/ai` → `src/index.ts`. */
  entries?: Readonly<Record<string, string>>;
  /** The path aliases of the `tsconfig.json` beside it, and the places that each
   * may stand for: `@/*` → `src/*`. None without such a file. */
  aliases?: Readonly<Record<string, readonly string[]>>;
  /** The settings of a test runner in it, by the name of the runner. */
  settings?: Readonly<Record<string, unknown>>;
}

/** A JavaScript or TypeScript file. */
export const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;

/** A repo-relative path for `file` under `dir`, or null above the root. */
export function under(dir: string, file: string): string | null {
  const joined = path.posix.normalize(path.posix.join(dir, file));
  return joined.startsWith('../') ? null : joined;
}

/** The package an import names: `@acme/ai` for `@acme/ai/models`. */
export const packageNamed = (specifier: string): string =>
  /^(?:@[^/]+\/)?[^/]*/.exec(specifier)![0];
/** A dependency that is given by its place, not by a version. */
export const PLACE = /^(?:(workspace|npm|file|link|portal):|(?=\.))(.*)$/;

/** The folder of the repository in which that package is, or null. */
function folderAt({
  place,
  name,
  dir,
  named,
}: {
  place: string;
  name: string;
  /** The folder of the `package.json`. */
  dir: string;
  /** The repository's packages, each with its folder. */
  named: ReadonlyMap<string | undefined, string>;
}): string | null {
  const [, kind, to] = PLACE.exec(place)!;
  const [target] = /^(?:@[^/]+\/)?[^@]*/.exec(to)!;
  if (kind === 'npm') return named.get(target) ?? null;
  // It is somewhere in the repository, also when its name is not found.
  if (kind === 'workspace' && !to.startsWith('.'))
    return named.get(target) ?? named.get(name) ?? '';
  return under(dir, to)?.replace(/^\.?\/?$|\/$/, '') ?? null;
}

/** The folders of the repository's own packages, by the name of each and by the
 * others that a `package.json` gives it: `"brain": "file:../core"`. */
export function ownPackages(
  manifests: readonly Manifest[]
): Map<string | undefined, Set<string>> {
  const named = new Map(manifests.map((m) => [m.name, m.dir]));
  const own = new Map([...named].map(([name, dir]) => [name, new Set([dir])]));
  for (const { dir, places = {} } of manifests)
    for (const [name, place] of Object.entries(places)) {
      const folder = folderAt({ place, name, dir, named });
      if (folder !== null)
        own.set(name, new Set([...(own.get(name) ?? []), folder]));
    }
  return own;
}

/** The packages that a `package.json` lists and that are none of the repository
 * itself. */
export function installedPackages(manifests: readonly Manifest[]): Set<string> {
  const own = ownPackages(manifests);
  return new Set(
    manifests.flatMap((m) => m.packages ?? []).filter((p) => !own.has(p))
  );
}

/** A script by its name, which a scanned file gives: `constructor` is none. */
export const scriptOf = (
  { scripts }: Pick<Manifest, 'scripts'> = { scripts: {} },
  name: string
): string | undefined =>
  Object.hasOwn(scripts, name) ? scripts[name] : undefined;

/** The scripts `text` runs with `npm|pnpm|yarn [flags] [run] <name>`, in
 * order, each with the place it runs in. */
export const aliasCalls = (text: string): AliasCall[] =>
  withPrograms(commandsIn({ text })).flatMap((c) => c.call ?? []);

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
  const own = manifests.find((m) => m.dir === dir);
  const root = manifests.find((m) => m.dir === '');
  const names = aliasNames(text);
  const found = names.flatMap(
    (n) => scriptOf(own, n) ?? scriptOf(root, n) ?? []
  );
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

/** Whether one `--filter` selects the package; null when it may. */
function picks(filter: string, { name = '', dir }: Manifest): boolean | null {
  // `x...` also selects the packages that x needs.
  const text = filter.replace(/^\.\.\.|\.\.\.$/g, '');
  if (!/^[\w@./*-]+$/.test(text) || text.split('*').length > 4) return null;
  const place = path.posix.normalize(text).replace(/\/$/, '');
  const isHit =
    [name, name.replace(/^@.*\//, '')].some((n) =>
      path.posix.matchesGlob(n, text)
    ) || path.posix.matchesGlob(dir || '.', place);
  const isMaybe = text !== filter || dir.startsWith(`${place}/`);
  return isHit || (isMaybe ? null : false);
}

/** Whether the filters of a call, with a comma between, select the package.
 * `!x` leaves a package out. */
function isSelected(filters: string, manifest: Manifest): boolean | null {
  const all = filters.split(',');
  const answers = all
    .filter((f) => !f.startsWith('!'))
    .map((f) => picks(f, manifest));
  const isIn = answers.length === 0 || answers.includes(true);
  const isOut = all
    .filter((f) => f.startsWith('!'))
    .map((f) => picks(f.slice(1), manifest));
  if (isOut.includes(true) || !(isIn || answers.includes(null))) return false;
  return isIn && !isOut.includes(null) ? true : null;
}

/** The packages whose script a call in the folder `dir` runs; `isMaybe` for one
 * that its filter need not select. npm ends with an error where there is no
 * such script. */
export function packagesRun({
  manifests,
  dir,
  call,
}: {
  manifests: readonly Manifest[];
  dir: string;
  call: AliasCall;
}): (Manifest & { isMaybe?: true })[] {
  const { name, filter, isAll, folder } = call;
  if (isPlaceUnknown(call, dir)) return [];
  const having = manifests.filter((m) => Object.hasOwn(m.scripts, name));
  if (filter !== null)
    return having.flatMap((m) => {
      const answer = isSelected(filter, m);
      if (answer === false) return [];
      return answer ? [m] : [{ ...m, isMaybe: true as const }];
    });
  const inner = having.filter((m) => m.dir !== '');
  // The root is not one of the workspaces.
  if (isAll) return inner.length > 0 ? inner : having;
  const at = under(dir, folder ?? '');
  const own = at === null ? null : packageOf(manifests, `${at}/x`);
  return having.filter((m) => m.dir === own);
}

/** A script, or a shell file with its path in `from`. */
export interface ScriptText {
  text: string;
  from?: string;
  /** Only a program that may not run it names it. */
  isGuess?: true;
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

/** Where the `.sh` files that a script names may be, sorted. */
export function shellPlaces(script: ScriptText & { dir: string }) {
  const folders = foldersOf(script);
  return (commands: readonly Command[]): string[] =>
    inFolders(
      folders,
      commands.flatMap(({ file }) => (file ? [withoutVariable(file)] : []))
    );
}

/** The `.sh` files a script runs, by itself or with a shell, also those behind
 * a program that may not run them. */
export const shellFiles = (script: ScriptText & { dir: string }) =>
  shellPlaces(script)(withPrograms(commandsIn(script)));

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
  // The guesses come last; the list grows while it is read.
  for (const isGuess of [false, true])
    for (const part of parts) {
      const commands = withPrograms(commandsIn(part)).filter(
        (c) => isGuess || !c.isGuess
      );
      for (const file of shellPlaces({ dir, ...part })(commands)) {
        const own = shellTexts.get(file);
        if (own === undefined || seen.has(file)) continue;
        seen.add(file);
        parts.push({ text: own, from: file, ...(isGuess && { isGuess }) });
      }
    }
  return parts;
}

/** Programs that run the file they get. */
const RUNS_A_FILE =
  /^(?:node|tsx|ts-node(?:-esm)?|vite-node|jiti|bun|deno|python[\d.]*|uv)$/;
/** They find `x.js` and `x/index.js` by the name `x`. */
const NEEDS_NO_ENDING = /^(?:node|tsx|ts-node)$/;
/** Their flags that take the next word. */
const TAKES_WORD =
  /^(?:-[rCPW]|--(?:require|import|(?:experimental-)?loader|env-file|tsconfig|project|conditions|with))$/;
/** After these comes a text, a module, a folder or a choice of tests. */
const HAS_NO_FILE = /^(?:-[ecpm]|-pe|--(?:eval|print|test|cwd)|test)$/;
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|sh)$/;

interface ProgramRun {
  /** Files loaded before it: `--import ./env.mjs`. A name of a package
   * (`-r dotenv/config`) is no file here. */
  before: string[];
  /** The program; none for a text (`-e`), a module or a choice of tests. */
  file?: string;
  /** The words after it. */
  args: string[];
  /** Behind another program that need not run it. */
  isGuess: boolean;
}

/** What `node a.mjs` and the like run; null for another command. */
export function programRun(words: readonly string[]): ProgramRun | null {
  // Also behind another program: `doppler run -- node x.mjs`.
  const at = words.findIndex((w) => RUNS_A_FILE.test(programOf(w)));
  const out: ProgramRun = {
    before: [],
    args: [],
    isGuess: at > 0 && words[at - 1] !== '--',
  };
  if (at < 0)
    return SOURCE_FILE.test(words[0])
      ? { ...out, file: words[0], args: words.slice(1) }
      : null;
  for (let i = at + 1; i < words.length; i += 1) {
    const word = words[i];
    if (HAS_NO_FILE.test(word)) break;
    if (TAKES_WORD.test(words[i - 1])) {
      if (/^\.\.?\//.test(word)) out.before.push(word);
    } else if (
      !word.startsWith('-') &&
      (SOURCE_FILE.test(word) ||
        (word.includes('/') && NEEDS_NO_ENDING.test(programOf(words[at]))))
    )
      return { ...out, file: word, args: words.slice(i + 1) };
  }
  return out;
}

/** The files that must be there for a script to run. Without those whose place
 * is not known: a variable, a pattern, a folder above the repository. */
export function programFiles({
  dir,
  text,
}: {
  dir: string;
  text: string;
}): string[] {
  // `scripts\x.mjs` is a path on Windows only.
  if (/\\\w/.test(text)) return [];
  return commandsIn({ text }).flatMap(({ words, file, folder, isGuess }) => {
    if (isGuess || folder === null || RUNS_NO_OTHER.has(programOf(words[0])))
      return [];
    const run = programRun(words);
    return (file ? [file] : [...(run?.before ?? []), run?.file ?? []].flat())
      .filter((name) => !/[$*~{]|^\//.test(name))
      .flatMap((name) => under(path.posix.join(dir, folder), name) ?? []);
  });
}
