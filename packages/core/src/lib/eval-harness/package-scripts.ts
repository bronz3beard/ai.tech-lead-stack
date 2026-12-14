/**
 * `package.json` scripts as the control joins read them (plan E2b, E2c): one
 * level of `npm|pnpm|yarn [run] <name>` aliases, the entry file a `tsx` or
 * `node` command runs, and the `.sh` files a script calls. Pure: callers pass
 * the manifests and texts.
 */
export interface Manifest {
  /** Repo-relative folder of the `package.json` ('' for the root). */
  dir: string;
  scripts: Record<string, string>;
}

const ALIAS = /\b(?:npm|pnpm|yarn)\s+(?:run\s+)?([A-Za-z][\w:.-]*)/g;

/** `text`, then the text of each script it names (its package, then the
 * root), one level deep. */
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
  const names = [...new Set([...text.matchAll(ALIAS)].map((m) => m[1]))];
  const found = names.flatMap((n) => own[n] ?? root[n] ?? []);
  return [text, ...found].join('\n');
}
