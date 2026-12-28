/**
 * Relative imports between the scanned files (plan E2a; resolution starts in
 * E1i for the MCP tool handlers), by `import` or a written `require`: a built
 * ending (`.js`→`.ts`), no ending, and folder index files.
 */
import path from 'node:path';

import type ts from 'typescript';

import { importsOf } from './ast';
import {
  CODE_FILE,
  installedPackages,
  type Manifest,
  ownPackages,
  packageNamed,
} from './package-scripts';
import { isTestPath } from './walk';

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];
/** The ending of a built file → those of its source. */
const TS_FOR: Record<string, string[]> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

interface Named {
  from: string;
  specifier: string;
}
/** The files of the repository, and which of them the names of its own packages
 * (`@acme/ai`) and path aliases (`@/llm`) stand for. */
type Files = Pick<ReadonlySet<string>, 'has'> & {
  named?: (at: Named) => string | null;
};

/** The scanned file that a relative specifier, the name of an own package or a
 * path alias points at, else null. */
export function resolveImport({
  from,
  specifier,
  files,
}: Named & { files: Files }): string | null {
  if (!/^\.\.?(?:\/|$)/.test(specifier))
    return files.named?.({ from, specifier }) ?? null;
  const base = path.posix.join(path.posix.dirname(from), specifier);
  if (base.startsWith('../')) return null;
  const ext = path.posix.extname(base);
  // `.`, `..` and `../` name a folder, never a file with its name.
  const asFile = /(?:^|\/)\.{0,2}$/.test(specifier)
    ? []
    : [
        base,
        ...(TS_FOR[ext] ?? []).map((e) => base.slice(0, -ext.length) + e),
        ...EXTENSIONS.map((e) => base + e),
      ];
  const folder = base === '.' ? '' : base.replace(/\/?$/, '/');
  const candidates = [
    ...asFile,
    ...EXTENSIONS.map((e) => `${folder}index${e}`),
  ];
  return candidates.find((c) => files.has(c)) ?? null;
}

/** What `*` stands for in the alias `@/*`; null for one that does not fit. */
function restOf(alias: string, specifier: string): string | null {
  const [before, after] = alias.split('*');
  if (after === undefined) return specifier === alias ? '' : null;
  const end = specifier.length - after.length;
  const isFit = specifier.startsWith(before) && specifier.endsWith(after);
  return isFit && end >= before.length
    ? specifier.slice(before.length, end)
    : null;
}
/** Finds what a path alias stands for: those of the nearest folder count, and of
 * more than one that fits the longest. */
function aliasesOf(files: Files, manifests: readonly Manifest[]) {
  const nearest = manifests
    .filter((m) => m.aliases)
    .sort((a, b) => b.dir.length - a.dir.length)
    .map(({ dir, aliases = {} }) => ({
      isOver: (file: string) => dir === '' || file.startsWith(`${dir}/`),
      all: Object.entries(aliases).sort(
        ([a], [b]) => b.split('*')[0].length - a.split('*')[0].length
      ),
    }));
  return ({ from, specifier }: Named): string | null => {
    for (const [alias, to] of nearest.find((n) => n.isOver(from))?.all ?? []) {
      const rest = restOf(alias, specifier);
      if (rest === null) continue;
      const found = to.flatMap((place) => {
        const own = `./${place.replace('*', () => rest)}`;
        return resolveImport({ from: '', specifier: own, files }) ?? [];
      });
      return found[0] ?? null;
    }
    return null;
  };
}

/** Tells `files` what the names of the packages in the repository and their path
 * aliases stand for. A name that two packages have stands for nothing. */
export function withPackages<F extends Files>(
  files: F,
  manifests: readonly Manifest[]
): F {
  const all = manifests.flatMap(({ dir, entries = {} }) =>
    Object.entries(entries).map(([name, to]) => {
      const from = path.posix.join(dir, 'package.json');
      const specifier = `./${path.posix.normalize(to)}`;
      return [name, resolveImport({ from, specifier, files })] as const;
    })
  );
  const named = new Map<string, string>();
  const known = new Set<string>();
  for (const [name, file] of all) {
    if (file && !known.has(name)) named.set(name, file);
    else named.delete(name);
    known.add(name);
  }
  const aliased = aliasesOf(files, manifests);
  return Object.assign(files, {
    named: (at: Named) => named.get(at.specifier) ?? aliased(at),
  });
}

/** What a file imports or requires to run: a type is gone before the program
 * starts. */
export const codeImportsOf = (sf: ts.SourceFile): string[] =>
  importsOf(sf).flatMap((i) => (i.typeOnly ? [] : [i.specifier]));

/** Each parsed file → the parsed files that it surely imports, sorted. */
export function importGraph(
  sources: readonly ts.SourceFile[],
  files: Files = new Set(sources.map((sf) => sf.fileName))
): Map<string, string[]> {
  return new Map(
    sources.map((sf) => {
      const to = codeImportsOf(sf).flatMap((specifier) => {
        const f = resolveImport({ from: sf.fileName, specifier, files });
        return f ? [f] : [];
      });
      return [sf.fileName, [...new Set(to)].sort()];
    })
  );
}

/** Each file → the files that import it directly. */
export function usersOf(
  graph: Iterable<readonly [string, readonly string[]]>
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [from, to] of graph)
    for (const file of to) {
      const users = out.get(file);
      if (users) users.push(from);
      else out.set(file, [from]);
    }
  return out;
}

/** The same without the tests. */
export const importersOf = (graph: ReadonlyMap<string, readonly string[]>) =>
  usersOf([...graph].filter(([from]) => !isTestPath(from)));

/** Folder and file names that say nothing about what a file is for. */
const PLACES = new Set('index main src lib dist build @ ~ . ..'.split(' '));

/** The last part of a path that names a file: `llm` for `src/llm.ts`, for
 * `@/llm` and for `packages/llm/src/index.ts`. */
export function programName(file: string): string {
  const parts = file.replace(CODE_FILE, '').split('/');
  return parts.filter((p) => !PLACES.has(p)).at(-1) ?? parts.at(-1)!;
}

/** The code files, without the tests, by `programName`. */
export function filesByName(files: Iterable<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of files) {
    if (isTestPath(file)) continue;
    const name = programName(file);
    out.set(name, [...(out.get(name) ?? []), file]);
  }
  return out;
}

/** The modules of Node. Written out, for `node:module`, which lists them, can
 * load any module, and the harness imports nothing that can. */
const NODE_MODULE =
  /^(?:node:.*|(?:assert|async_hooks|buffer|child_process|cluster|console|constants|crypto|dgram|diagnostics_channel|dns|domain|events|fs|http|http2|https|inspector|module|net|os|path|perf_hooks|process|punycode|querystring|readline|repl|stream|string_decoder|sys|timers|tls|trace_events|tty|url|util|v8|vm|wasi|worker_threads|zlib)(?:\/.*)?)$/;
export const isOfNode = (specifier: string) => NODE_MODULE.test(specifier);

interface Repository {
  sources: ReadonlyMap<string, ts.SourceFile>;
  manifests: readonly Manifest[];
}
/** The files that `specifier` may mean in the file `from`: the one that it
 * surely stands for, else every file with its last name (`@/llm` without a `paths`
 * in a `tsconfig.json`, `src/llm`, `../dist/llm.js`). For
 * a package of the repository without such a file it is every file in there. A
 * module of Node and another package that a `package.json` lists are no files
 * here. */
export function importTargets({ sources, manifests }: Repository) {
  const own = ownPackages(manifests);
  const installed = installedPackages(manifests);
  const byName = filesByName(sources.keys());
  const all = [...byName.values()].flat();
  const inFolders = new Map<string, string[]>();
  const filesIn = (dir: string) => {
    const files =
      inFolders.get(dir) ??
      all.filter((f) => dir === '' || f.startsWith(`${dir}/`));
    inFolders.set(dir, files);
    return files;
  };
  const packageOf = (file: string) =>
    manifests
      .map((m) => m.dir)
      .filter((dir) => dir === '' || file.startsWith(`${dir}/`))
      .reduce((a, b) => (b.length > a.length ? b : a), '');
  return (from: string, specifier: string): string[] => {
    const exact = resolveImport({ from, specifier, files: sources });
    if (exact) return [exact];
    const name = packageNamed(specifier);
    if (isOfNode(specifier) || installed.has(name)) return [];
    const named = byName.get(programName(specifier.replace(/^#/, ''))) ?? [];
    // `#llm` is a file of the package that `from` is in.
    const dirs = name.startsWith('#') ? [packageOf(from)] : own.get(name);
    const inside = [...(dirs ?? [])].flatMap(filesIn);
    const found = named.some((f) => inside.includes(f))
      ? named
      : [...named, ...inside];
    return found.filter((f) => f !== from);
  };
}

/** Each parsed file → the files it may import. */
export function mayImport(repository: Repository): Map<string, string[]> {
  const targets = importTargets(repository);
  return new Map(
    [...repository.sources].map(([file, sf]) => [
      file,
      [...new Set(codeImportsOf(sf).flatMap((s) => targets(file, s)))],
    ])
  );
}

/** Whether `from` imports `to` directly or through other files (cycle safe), by
 * a way on which none of the files in `without` is. */
export function reaches({
  graph,
  from,
  to,
  without = [],
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  from: string;
  to: string;
  without?: Iterable<string>;
}): boolean {
  const seen = new Set<string>(without);
  const queue = [...(graph.get(from) ?? [])];
  while (queue.length > 0) {
    const f = queue.shift()!;
    if (seen.has(f)) continue;
    if (f === to) return true;
    seen.add(f);
    queue.push(...(graph.get(f) ?? []));
  }
  return false;
}

/** `from` and every file that the graph leads to from there, by a way on which
 * none of the files in `without` is. */
export function reachedFrom({
  graph,
  from,
  without = [],
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  from: readonly string[];
  without?: Iterable<string>;
}): Set<string> {
  const left = new Set(without);
  const seen = new Set(from);
  // The set grows while it is read.
  for (const file of seen)
    for (const next of graph.get(file) ?? [])
      if (!left.has(next)) seen.add(next);
  return seen;
}
