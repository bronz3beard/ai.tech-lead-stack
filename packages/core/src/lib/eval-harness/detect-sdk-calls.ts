/**
 * AI SDK call sites (plan E1b): `generateText`, `streamText`, `generateObject`,
 * `streamObject`, `embed`, `embedMany`, imported from `ai` by name, alias or
 * namespace. A wrapper that re-exports them under another name is a known miss.
 */
import ts from 'typescript';

import { callsOf, importsOf } from './ast';
import { literalText } from './classify-provider';
import { callAt, type Shape, shapedBy, shapeOf } from './detect-direct-calls';
import type { Touchpoint, TouchpointClass } from './inventory-schema';
import { optionAt, valueOf } from './options';

export const SDK_FUNCTIONS = new Set([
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

/** The shape a call asks its answer to have. One written at the call counts,
 * also when other options are spread after it. */
function askedShape(callee: string, options: ts.Expression | undefined): Shape {
  const output = optionAt(options, 'output');
  if (callee.endsWith('Object')) {
    const kind = output && literalText(valueOf(output));
    if (kind === 'no-schema') return 'json';
    return shapedBy(options, kind === 'enum' ? 'enum' : 'schema');
  }
  if (output) return shapeOf(output, false);
  return optionAt(options, 'schema') ? 'schema' : 'none';
}

function classOf(
  { callee, shape }: { callee: string; shape: Shape },
  keys: string[]
): TouchpointClass {
  if (callee === 'embed' || callee === 'embedMany') return 'embedding';
  if (keys.includes('tools')) return 'tool-use';
  return shape === 'none' ? 'text-generation' : 'structured-output';
}

/** The calls whose output cannot be read (`output` passed in, options from
 * elsewhere): their missing schema is unknown, not absent. */
export const unreadOutputs = ({
  touchpoints,
  sources,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'line' | 'callee'>[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): string[] =>
  touchpoints
    .filter((t) => {
      const sf = SDK_FUNCTIONS.has(t.callee) && sources.get(t.file);
      const call = sf && callAt(sf, t);
      return call && askedShape(t.callee, call.arguments[0]) === 'unread';
    })
    .map((t) => t.id);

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
    const shape = askedShape(fn, node.arguments[0]);
    return [
      {
        id: `${sf.fileName}#${fn}:${n}`,
        file: sf.fileName,
        line,
        callee: fn,
        class: classOf({ callee: fn, shape }, keys),
        usesTools: keys.includes('tools'),
        usesSchema: shape === 'schema',
        hasOutputCap: keys.includes('maxOutputTokens'),
        call: node,
      },
    ];
  });
}
