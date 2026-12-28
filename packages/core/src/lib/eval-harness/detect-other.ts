/**
 * AI touchpoints that are not AI SDK calls (plan E1d): raw `fetch` to an
 * embeddings endpoint, agent CLI commands, the MCP tool handler. Syntax
 * only; a URL or command built at run time is a known miss.
 */
import ts from 'typescript';

import { blankWords } from '../secret-lines';
import { AGENT_CLIS } from './agent-clis';
import { agentCommandsOf } from './agent-commands';
import { callsOf, lineOf } from './ast';
import { bindingOf, type Candidate } from './classify-provider';
import type { Provider, TouchpointClass } from './inventory-schema';
import { sourceText } from './source-text';
import type { Sources } from './trace-client';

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

/** A literal, or what a setting falls back to (`process.env.X ?? '<literal>'`);
 * an identifier follows its nearest `const`. */
function urlText(e: ts.Expression | undefined): string | null {
  if (!e) return null;
  if (ts.isIdentifier(e)) {
    const init = bindingOf(e);
    return init && !ts.isIdentifier(init) ? urlText(init) : null;
  }
  if (
    ts.isBinaryExpression(e) &&
    /^(?:\?\?|\|\|)$/.test(e.operatorToken.getText()) &&
    /^process\.env\b/.test(e.left.getText())
  )
    return literal(e.right);
  return literal(e);
}

/** The provider of an agent command; one that may start several agents has each
 * of them as a candidate. */
function providerOf(cli: string): Omit<Provider, 'evidence'> {
  const all = new Map(
    cli
      .split('/')
      .map((name) => AGENT_CLIS[name])
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, locality }) => [name, { name, locality } as Candidate])
  );
  const candidates = [...all.values()];
  return candidates.length === 1
    ? candidates[0]
    : { name: 'unknown', locality: 'dynamic', candidates };
}

export function detectOther(
  sf: ts.SourceFile,
  sources?: Sources
): OtherTouchpoint[] {
  const out: OtherTouchpoint[] = [];
  const file = sf.fileName;
  for (const { node, callee, receiver, line } of callsOf(sf)) {
    if (callee !== 'fetch' || receiver !== null) continue;
    const url = urlText(node.arguments[0]);
    // An address without a host is the app's own server.
    if (!url?.includes(EMBEDDINGS_PATH) || !/^https?:/i.test(url)) continue;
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
  const counts = new Map<string, number>();
  for (const { cli, words, node } of agentCommandsOf(sf, sources)) {
    const n = (counts.get(cli) ?? 0) + 1;
    counts.set(cli, n);
    const provider = {
      ...providerOf(cli),
      evidence: `[${sourceText(blankWords(words.map((w) => w ?? '…')).join(' '), 120)}]`,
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
