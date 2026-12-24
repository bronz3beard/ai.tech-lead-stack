/**
 * AI touchpoints that are not AI SDK calls (plan E1d): raw `fetch` to an
 * embeddings endpoint, agent CLI argument arrays, the MCP tool handler. Syntax
 * only; a URL or command built at run time is a known miss.
 */
import ts from 'typescript';

import { callsOf, lineOf } from './ast';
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
type Concrete = Pick<Provider, 'name' | 'locality'>;
export const AGENT_CLIS: Record<string, Concrete> = {
  codex: { name: 'openai', locality: 'cloud' },
  claude: { name: 'anthropic', locality: 'cloud' },
  gemini: { name: 'google', locality: 'cloud' },
  agy: { name: 'google', locality: 'cloud' },
  ollama: { name: 'ollama', locality: 'local' },
};
export const PROMPT_ARGS = new Set(['exec', '-p', '--print', 'run']);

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
  const visit = (node: ts.Node): void => {
    if (ts.isArrayLiteralExpression(node)) {
      const words = node.elements.map((e) => literal(e));
      const cli = words[0] ?? '';
      if (AGENT_CLIS[cli] && words.some((w) => w && PROMPT_ARGS.has(w))) {
        const n = out.filter((t) => t.callee === cli).length + 1;
        const provider = {
          ...AGENT_CLIS[cli],
          evidence: `[${words.join(' ')}]`,
        };
        out.push({
          id: `${file}#agent-cli:${cli}:${n}`,
          file,
          line: lineOf(sf, node),
          callee: cli,
          class: 'agent-cli',
          provider,
          node,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const handler = callsOf(sf).find(
    (c) =>
      c.callee === 'setRequestHandler' &&
      c.node.arguments[0]?.getText(sf) === 'CallToolRequestSchema'
  );
  if (handler)
    out.push({
      id: `${file}#mcp-tools:1`,
      file,
      line: handler.line,
      callee: 'setRequestHandler',
      class: 'mcp-tool-surface',
      provider: {
        name: 'mcp-client',
        locality: 'dynamic',
        evidence: 'setRequestHandler(CallToolRequestSchema, …)',
      },
      node: handler.node,
    });
  return out;
}
