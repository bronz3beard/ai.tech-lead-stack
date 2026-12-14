/**
 * AI SDK call sites (plan E1b): `generateText`, `streamText`, `generateObject`,
 * `streamObject`, `embed`, `embedMany`, imported from `ai` by name, alias or
 * namespace. A wrapper that re-exports them under another name is a known miss.
 */
import ts from 'typescript';

import { callsOf, importsOf } from './ast';

const SDK_FUNCTIONS = new Set([
  'generateText',
  'streamText',
  'generateObject',
  'streamObject',
  'embed',
  'embedMany',
]);

export interface SdkCall {
  id: string;
  file: string;
  line: number;
  callee: string;
  call: ts.CallExpression;
}

export function detectSdkCalls(sf: ts.SourceFile): SdkCall[] {
  const named = new Map<string, string>();
  const namespaces = new Set<string>();
  for (const ref of importsOf(sf).filter((r) => r.specifier === 'ai')) {
    if (ref.namespace) namespaces.add(ref.namespace);
    for (const n of ref.named)
      if (SDK_FUNCTIONS.has(n.imported)) named.set(n.local, n.imported);
  }
  const ordinal = new Map<string, number>();
  return callsOf(sf).flatMap(({ node, callee, receiver, line }) => {
    const fn =
      receiver === null
        ? named.get(callee)
        : namespaces.has(receiver) && SDK_FUNCTIONS.has(callee)
          ? callee
          : undefined;
    if (!fn) return [];
    const n = (ordinal.get(fn) ?? 0) + 1;
    ordinal.set(fn, n);
    return [
      {
        id: `${sf.fileName}#${fn}:${n}`,
        file: sf.fileName,
        line,
        callee: fn,
        call: node,
      },
    ];
  });
}
