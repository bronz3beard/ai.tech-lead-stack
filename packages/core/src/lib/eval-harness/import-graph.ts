/**
 * Relative imports between the scanned files (plan E2a; resolution starts in
 * E1i for the MCP tool handlers), by `import` or a written `require`: a built
 * ending (`.js`→`.ts`), no ending, and folder index files.
 */
import path from 'node:path';

import type ts from 'typescript';

import { importsOf, requiresOf } from './ast';
import { CODE_FILE } from './package-scripts';
import { isTestPath } from './walk';

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];
/** The ending of a built file → those of its source. */
const TS_FOR: Record<string, string[]> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

/** The scanned file a relative specifier points at, else null. */
export function resolveImport({
  from,
  specifier,
  files,
}: {
  from: string;
  specifier: string;
  files: Pick<ReadonlySet<string>, 'has'>;
}): string | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
  const base = path.posix.join(path.posix.dirname(from), specifier);
  if (base.startsWith('../')) return null;
  const ext = path.posix.extname(base);
  const candidates = [
    base,
    ...(TS_FOR[ext] ?? []).map((e) => base.slice(0, -ext.length) + e),
    ...EXTENSIONS.map((e) => base + e),
    ...EXTENSIONS.map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => files.has(c)) ?? null;
}

/** What a file imports or requires to run: a type is gone before the program
 * starts. */
export const codeImportsOf = (sf: ts.SourceFile): string[] => [
  ...importsOf(sf).flatMap((i) => (i.typeOnly ? [] : [i.specifier])),
  ...requiresOf(sf),
];

/** Each parsed file → the parsed files it imports relatively, sorted. */
export function importGraph(
  sources: readonly ts.SourceFile[]
): Map<string, string[]> {
  const files = new Set(sources.map((sf) => sf.fileName));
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

/** Each file → the files that import it directly; tests are left out. */
export function importersOf(
  graph: ReadonlyMap<string, readonly string[]>
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [from, to] of graph)
    if (!isTestPath(from))
      for (const file of to) out.set(file, [...(out.get(file) ?? []), from]);
  return out;
}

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

/** The files `sf` may import: the target of a relative path, and every file with
 * the last name of another path that `mayBeFile`. The graph does not follow
 * those, because the alias settings are not read. */
export function importedOtherwise({
  sf,
  files,
  byName,
  mayBeFile,
}: {
  sf: ts.SourceFile;
  files: Pick<ReadonlySet<string>, 'has'>;
  byName: ReadonlyMap<string, readonly string[]>;
  mayBeFile: (specifier: string) => boolean;
}): string[] {
  return codeImportsOf(sf).flatMap((specifier) => {
    const exact = resolveImport({ from: sf.fileName, specifier, files });
    if (exact) return [exact];
    if (!mayBeFile(specifier)) return [];
    const found = byName.get(programName(specifier.replace(/^#/, ''))) ?? [];
    return found.filter((f) => f !== sf.fileName);
  });
}

/** Whether `from` imports `to` directly or through other files (cycle safe). */
export function reaches({
  graph,
  from,
  to,
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  from: string;
  to: string;
}): boolean {
  const seen = new Set<string>();
  const queue = [...(graph.get(from) ?? [])];
  while (queue.length > 0) {
    const f = queue.shift()!;
    if (f === to) return true;
    if (seen.has(f)) continue;
    seen.add(f);
    queue.push(...(graph.get(f) ?? []));
  }
  return false;
}

/** `from` and every file they import, directly or through others. */
export function reachedFrom({
  graph,
  from,
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  from: readonly string[];
}): Set<string> {
  const seen = new Set<string>();
  const queue = [...from];
  for (let f = queue.pop(); f !== undefined; f = queue.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    queue.push(...(graph.get(f) ?? []));
  }
  return seen;
}
