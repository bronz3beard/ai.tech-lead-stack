/**
 * AI touchpoints that are not AI SDK calls (plan E1d): raw `fetch` to an
 * embeddings endpoint. Syntax only; a URL built at run time is a known miss.
 */
import ts from 'typescript';

import { callsOf } from './ast';
import { bindingOf } from './classify-provider';
import type { Provider, TouchpointClass } from './inventory-schema';

export interface OtherTouchpoint {
  id: string;
  file: string;
  line: number;
  callee: string;
  class: TouchpointClass;
  provider: Provider;
  node: ts.Node;
}

const EMBEDDINGS_PATH = '/api/embeddings';

const literal = (e: ts.Expression) =>
  ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)
    ? e.text
    : null;

/** A literal, or `process.env.X || '<literal>'`; an identifier follows its nearest `const`. */
function urlText(e: ts.Expression | undefined): string | null {
  if (!e) return null;
  if (ts.isIdentifier(e)) {
    const init = bindingOf(e);
    return init && !ts.isIdentifier(init) ? urlText(init) : null;
  }
  if (
    ts.isBinaryExpression(e) &&
    e.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
    ts.isPropertyAccessExpression(e.left) &&
    e.left.expression.getText() === 'process.env'
  )
    return literal(e.right);
  return literal(e);
}

export function detectOther(sf: ts.SourceFile): OtherTouchpoint[] {
  const out: OtherTouchpoint[] = [];
  const file = sf.fileName;
  for (const { node, callee, receiver, line } of callsOf(sf)) {
    if (callee !== 'fetch' || receiver !== null) continue;
    if (!urlText(node.arguments[0])?.includes(EMBEDDINGS_PATH)) continue;
    const n = out.filter((t) => t.callee === 'fetch').length + 1;
    out.push({
      id: `${file}#fetch:${n}`,
      file,
      line,
      callee: 'fetch',
      class: 'embedding',
      provider: {
        name: 'ollama',
        locality: 'local',
        evidence: `fetch to ${EMBEDDINGS_PATH}`,
      },
      node,
    });
  }
  return out;
}
