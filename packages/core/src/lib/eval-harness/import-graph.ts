/**
 * Relative imports between the scanned files (plan E2a; resolution starts in
 * E1i for the MCP tool handlers). `.js`→`.ts` as the core jest
 * `moduleNameMapper`, extensionless specifiers, and folder index files.
 */
import path from 'node:path';

import type ts from 'typescript';

import { importsOf } from './ast';
import { isTestPath } from './walk';

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];
const TS_FOR: Record<string, string> = {
  '.js': '.ts',
  '.mjs': '.mts',
  '.cjs': '.cts',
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
    ...(TS_FOR[ext] ? [base.slice(0, -ext.length) + TS_FOR[ext]] : []),
    ...EXTENSIONS.map((e) => base + e),
    ...EXTENSIONS.map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => files.has(c)) ?? null;
}

/** Each parsed file → the parsed files it imports relatively, sorted. */
export function importGraph(
  sources: readonly ts.SourceFile[]
): Map<string, string[]> {
  const files = new Set(sources.map((sf) => sf.fileName));
  return new Map(
    sources.map((sf) => {
      const to = importsOf(sf).flatMap(({ specifier }) => {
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
