/**
 * AI touchpoints that are not AI SDK calls (plan E1d): raw `fetch` to an
 * embeddings endpoint, agent CLI commands, the MCP tool handler. Syntax
 * only; a URL or command built at run time is a known miss.
 */
import ts from 'typescript';

import { blankWords } from '../secret-lines';
import { callsOf, importsOf, lineOf, oncePer } from './ast';
import { bindingOf } from './classify-provider';
import type { Provider, TouchpointClass } from './inventory-schema';
import { valueOf } from './options';
import { sourceText } from './source-text';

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
/** The name of something that starts a program. */
export const STARTS =
  /spawn|exec|run|pipe|shell|system|command|cmd|process|\bzx\b/i;

const literal = (e: ts.Expression) =>
  ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)
    ? e.text
    : null;

/** The words of a command, null for one that is not a literal: an array, a call
 * with a name and an array (`spawn('claude', ['-p', q])`), or a template after
 * `$`. */
function wordsIn(n: ts.Node): (string | null)[] {
  if (ts.isArrayLiteralExpression(n)) return n.elements.map(literal);
  if (ts.isTaggedTemplateExpression(n)) {
    const tag = ts.isCallExpression(n.tag) ? n.tag.expression : n.tag;
    if (!ts.isIdentifier(tag) || tag.text !== '$') return [];
    const text = ts.isTemplateExpression(n.template)
      ? [n.template.head, ...n.template.templateSpans.map((s) => s.literal)]
      : [n.template];
    return text.flatMap((part) => part.text.trim().split(/\s+/));
  }
  if (!ts.isCallExpression(n) || n.arguments.length < 2) return [];
  const name = literal(n.arguments[0]);
  if (name === null || !Object.hasOwn(AGENT_CLIS, name)) return [];
  const args = valueOf(n.arguments[1]);
  // `spawn('claude', ['claude', '-p'])`: the array is found by itself.
  return ts.isArrayLiteralExpression(args) && !agentCommand(args)
    ? [name, ...args.elements.map(literal)]
    : [];
}

/** The agent command written at `n`, when it gives the agent a prompt. */
function agentCommand(n: ts.Node) {
  const words = wordsIn(n);
  const cli = words[0] ?? '';
  return Object.hasOwn(AGENT_CLIS, cli) &&
    words.some((w) => w && PROMPT_ARGS.has(w))
    ? { cli, words }
    : null;
}

const isMixed = oncePer((list: ts.ArrayLiteralExpression) =>
  list.elements.some((e) => !agentCommand(e))
);

/** Whether `n` is one of a list of commands and asks its agent nothing:
 * `[['ollama', 'run'], ['docker', 'run']]`. A list of agents only may be there
 * to start each. */
const isSuggestion = (n: ts.Node, words: (string | null)[]) =>
  ts.isArrayLiteralExpression(n) &&
  ts.isArrayLiteralExpression(n.parent) &&
  PROMPT_ARGS.has(words.at(-1) ?? '') &&
  isMixed(n.parent);

/** The agent commands of a file, in source order. */
export const agentCommandsOf = oncePer((sf: ts.SourceFile) => {
  const out: { cli: string; words: (string | null)[]; node: ts.Node }[] = [];
  const startsNothing = ![
    ...callsOf(sf).map((c) => c.callee),
    ...importsOf(sf).map((i) => i.specifier),
  ].some((name) => STARTS.test(name));
  const visit = (node: ts.Node): void => {
    const command = agentCommand(node);
    if (command && !(startsNothing && isSuggestion(node, command.words)))
      out.push({ ...command, node });
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
});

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
  for (const { cli, words, node } of agentCommandsOf(sf)) {
    const n = (counts.get(cli) ?? 0) + 1;
    counts.set(cli, n);
    const provider = {
      ...AGENT_CLIS[cli],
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
