/**
 * Blast radius (plan E1g, §6.4): what code next to a touchpoint can do, from
 * signals in its file. 0 none · 1 file writes · 2 shell or network.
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

/** Every blast signal in one file. */
export function signalsIn(sf: ts.SourceFile): BlastSignal[] {
  const file = sf.fileName;
  const out: BlastSignal[] = [];
  const fsNames = new Map<string, string>();
  const fsNamespaces = new Set<string>();
  for (const ref of importsOf(sf)) {
    if (SHELL_OR_NET.has(ref.specifier))
      out.push({ level: 2, signal: `import ${ref.specifier}`, file });
    if (!FS_MODULES.has(ref.specifier)) continue;
    if (ref.namespace) fsNamespaces.add(ref.namespace);
    for (const n of ref.named) fsNames.set(n.local, n.imported);
  }
  for (const { callee, receiver } of callsOf(sf)) {
    if (callee === 'fetch' && receiver === null)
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
