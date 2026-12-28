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
/** Flags that take the next word as their value. */
const VALUE_FLAGS = new Set(['--filter', '-F', '-C', '--dir', '--prefix']);
/** Package-manager commands that are not scripts. */
const BUILTINS = new Set(['exec', 'dlx', 'install', 'i', 'ci', 'add', 'x']);
const NAME = /^[A-Za-z][\w:.-]*$/;

/** The scripts `text` runs with `npm|pnpm|yarn [flags] [run] <name>`, in
 * order, with the package a `--filter` or `-F` selects (null: the cwd). */
export function aliasCalls(text: string) {
  const words = text.replace(/(&&|\|\||[;|])/g, ' $1 ').split(/\s+/);
  const calls: { name: string; filter: string | null }[] = [];
  words.forEach((word, i) => {
    if (!MANAGERS.has(word)) return;
    let filter: string | null = null;
    let j = i + 1;
    while (words[j]?.startsWith('-')) {
      const eq = words[j].indexOf('=');
      const flag = eq < 0 ? words[j] : words[j].slice(0, eq);
      const value = eq < 0 ? words[j + 1] : words[j].slice(eq + 1);
      if (flag === '--filter' || flag === '-F') filter = value ?? null;
      j += eq < 0 && VALUE_FLAGS.has(flag) ? 2 : 1;
    }
    if (words[j] === 'run' || words[j] === 'run-script') j += 1;
    const name = words[j];
    if (name && NAME.test(name) && !BUILTINS.has(name))
      calls.push({ name, filter });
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

/** The `.sh` files `text` runs with `bash` or `sh`, sorted. */
export function shellFiles({
  dir,
  text,
}: {
  dir: string;
  text: string;
}): string[] {
  const files = [...text.matchAll(/\b(?:bash|sh)\s+([^\s;&|]+\.sh)\b/g)]
    .map((m) => under(dir, m[1]))
    .filter((f): f is string => f !== null);
  return [...new Set(files)].sort();
}

/** The words of a script or a shell file, without its comment lines. */
export const wordsOf = (text: string) =>
  text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .flatMap((line) => line.split(/[\s"'`()=;|&<>]+/));

/** The code files `text` names, comment lines left out, as they may be written
 * from `dir` or the root. A leading `$VAR/` stands for one of the two. */
export function codeFiles({
  dir,
  text,
}: {
  dir: string;
  text: string;
}): string[] {
  const words = wordsOf(text)
    .map((w) => (w.startsWith('$') ? w.slice(w.indexOf('/') + 1) : w))
    .filter((w) => CODE_FILE.test(w) && !w.includes('*'));
  const files = words.flatMap((w) => [under(dir, w), under('', w)]);
  return [...new Set(files)].filter((f): f is string => f !== null).sort();
}
