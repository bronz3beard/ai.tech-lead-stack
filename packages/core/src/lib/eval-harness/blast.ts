/**
 * Blast radius (plan E1g, §6.4): what code next to a touchpoint can do, from
 * signals in its file. 0 none · 1 file writes · 2 shell or network · 3 auth,
 * money or migration (Prisma writes, or an `auth`/`payments`/`billing`/
 * `migrations` path segment). A database client not named `prisma` is a miss.
 */
import ts from 'typescript';

import { callsOf, importsOf } from './ast';
import type { Touchpoint } from './inventory-schema';

export type BlastSignal = Touchpoint['blastSignals'][number];

const FS_MODULES = new Set(
  ['fs', 'fs/promises'].flatMap((m) => [m, `node:${m}`])
);
const FS_WRITES = 'writeFile appendFile rename rm unlink mkdir'.split(' ');
const isFsWrite = (name: string) =>
  FS_WRITES.some((w) => name === w || name === `${w}Sync`);
const SHELL_OR_NET = new Set(
  ['child_process', 'http', 'https', 'net'].flatMap((m) => [m, `node:${m}`])
);

/** `fetch(…)`, `globalThis.fetch(…)` or `window.fetch(…)`. */
const GLOBALS = new Set([null, 'globalThis', 'window']);

/** Default imports of the fs modules (`import fs from 'node:fs'`), which act
 * as namespaces; `importsOf` does not record default bindings. */
function fsDefaults(sf: ts.SourceFile): string[] {
  return sf.statements.flatMap((s) =>
    ts.isImportDeclaration(s) &&
    ts.isStringLiteral(s.moduleSpecifier) &&
    FS_MODULES.has(s.moduleSpecifier.text) &&
    s.importClause?.name
      ? [s.importClause.name.text]
      : []
  );
}

const RISKY_SEGMENTS = new Set(['auth', 'payments', 'billing', 'migrations']);
const PRISMA_WRITES = new Set(['create', 'update', 'delete', 'upsert']);

/** `prisma.<model>.<write>(…)` or `prisma.$executeRaw…`, on a `prisma` chain. */
function prismaWrite(node: ts.Node): string | null {
  const target = ts.isCallExpression(node)
    ? node.expression
    : ts.isTaggedTemplateExpression(node)
      ? node.tag
      : null;
  if (!target || !ts.isPropertyAccessExpression(target)) return null;
  const op = target.name.text;
  const onPrisma = /\bprisma\b/i.test(target.expression.getText());
  if (!onPrisma) return null;
  return PRISMA_WRITES.has(op) || op.startsWith('$executeRaw') ? op : null;
}

/** What the path alone says, in any language. */
export const pathSignals = (file: string): BlastSignal[] =>
  file
    .split('/')
    .filter((x) => RISKY_SEGMENTS.has(x))
    .map((segment) => ({ level: 3, signal: `path segment ${segment}`, file }));

/** Every blast signal in one file. */
export function signalsIn(sf: ts.SourceFile): BlastSignal[] {
  const file = sf.fileName;
  const out: BlastSignal[] = [];
  const fsNames = new Map<string, string>();
  const fsNamespaces = new Set<string>(fsDefaults(sf));
  for (const ref of importsOf(sf)) {
    if (SHELL_OR_NET.has(ref.specifier))
      out.push({ level: 2, signal: `import ${ref.specifier}`, file });
    if (!FS_MODULES.has(ref.specifier)) continue;
    if (ref.namespace) fsNamespaces.add(ref.namespace);
    for (const n of ref.named) fsNames.set(n.local, n.imported);
  }
  for (const { callee, receiver } of callsOf(sf)) {
    if (callee === 'fetch' && GLOBALS.has(receiver))
      out.push({ level: 2, signal: 'fetch', file });
    const fsName =
      receiver === null
        ? fsNames.get(callee)
        : fsNamespaces.has(receiver)
          ? callee
          : undefined;
    if (fsName && isFsWrite(fsName))
      out.push({ level: 1, signal: `fs ${fsName}`, file });
  }
  out.push(...pathSignals(file));
  const visit = (node: ts.Node): void => {
    const op = prismaWrite(node);
    if (op) out.push({ level: 3, signal: `prisma ${op}`, file });
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** The maximum level, and the signals sorted by level (high first), file, signal. */
export function blastOf(signals: BlastSignal[]): {
  blast: number;
  blastSignals: BlastSignal[];
} {
  const key = (s: BlastSignal) =>
    `${9 - s.level}\u0000${s.file}\u0000${s.signal}`;
  const unique = new Map(signals.map((s) => [key(s), s]));
  const blastSignals = [...unique.keys()].sort().map((k) => unique.get(k)!);
  return { blast: blastSignals[0]?.level ?? 0, blastSignals };
}
