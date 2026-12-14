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
  scripts: Record<string, string>;
}

const ALIAS = /\b(?:npm|pnpm|yarn)\s+(?:run\s+)?([A-Za-z][\w:.-]*)/g;
const CODE_FILE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const SEPARATORS = new Set(['&&', '||', ';', '|']);

/** A repo-relative path for `file` under `dir`, or null above the root. */
function under(dir: string, file: string): string | null {
  const joined = path.posix.normalize(path.posix.join(dir, file));
  return joined.startsWith('../') ? null : joined;
}

/** The script names `text` runs with `npm|pnpm|yarn [run] <name>`, in order. */
export const aliasNames = (text: string) => [
  ...new Set([...text.matchAll(ALIAS)].map((m) => m[1])),
];

/** `text`, then the text of each script it names (its package, then the
 * root), one level deep. `pnpm --filter <pkg> run <name>` is not followed:
 * that script is read from the package's own `package.json`, which the walk
 * lists, so it is found there once. */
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
