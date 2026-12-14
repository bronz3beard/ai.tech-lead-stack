/**
 * AI SDK call sites (plan E1b): `generateText`, `streamText`, `generateObject`,
 * `streamObject`, `embed`, `embedMany`, imported from `ai` by name, alias or
 * namespace. A wrapper that re-exports them under another name is a known miss.
 */
import ts from 'typescript';

import { callsOf, importsOf } from './ast';
import type { TouchpointClass } from './inventory-schema';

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
  class: TouchpointClass;
  usesTools: boolean;
  usesSchema: boolean;
  hasOutputCap: boolean;
  call: ts.CallExpression;
}

const usesSchemaOf = (callee: string, keys: string[]) =>
  callee.endsWith('Object') ||
  keys.includes('output') ||
  keys.includes('schema');

function classOf(callee: string, keys: string[]): TouchpointClass {
  if (callee === 'embed' || callee === 'embedMany') return 'embedding';
  if (keys.includes('tools')) return 'tool-use';
  return usesSchemaOf(callee, keys) ? 'structured-output' : 'text-generation';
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
  return callsOf(sf).flatMap(({ node, callee, receiver, line, keys }) => {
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
        class: classOf(fn, keys),
        usesTools: keys.includes('tools'),
        usesSchema: usesSchemaOf(fn, keys),
        hasOutputCap: keys.includes('maxOutputTokens'),
        call: node,
      },
    ];
  });
}
