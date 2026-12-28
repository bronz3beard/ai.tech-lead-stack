/**
 * The agent commands of a file: `['claude', '-p', q]`, `spawn('claude', …)` or
 * a template after `$`, also when the name of the agent stands in a const, a
 * list or a table. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { isAgent, PROMPT_ARGS, STARTS } from './agent-clis';
import { callsOf, importsOf, oncePer, unwrap } from './ast';
import { nameOf } from './checks';
import { codeImportsOf, resolveImport } from './import-graph';
import { valueOf } from './options';
import type { Sources } from './trace-client';
import { writtenValues } from './written-values';

/** `names`: the agents it may start. A word is null when it is not written. */
interface AgentCommand {
  names: string[];
  words: (string | null)[];
}

const literal = (e: ts.Expression) =>
  ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)
    ? e.text
    : null;
const agentsIn = (values: readonly unknown[]) =>
  [...new Set(values.filter(isAgent))].sort();
const asksAgent = (words: readonly (string | null)[]) =>
  words.some((w) => w !== null && PROMPT_ARGS.has(w));

/** The words of an array or of a template after `$`, and its first one. */
function written(n: ts.Node) {
  if (ts.isArrayLiteralExpression(n))
    return { first: n.elements[0], words: n.elements.map(literal) };
  if (!ts.isTaggedTemplateExpression(n)) return null;
  const tag = ts.isCallExpression(n.tag) ? n.tag.expression : n.tag;
  if (!ts.isIdentifier(tag) || tag.text !== '$') return null;
  const t = n.template;
  const parts = ts.isTemplateExpression(t)
    ? [t.head, ...t.templateSpans.map((s) => s.literal)]
    : [t];
  const words = parts.flatMap((p) => p.text.trim().split(/\s+/));
  return {
    first: ts.isTemplateExpression(t) ? t.templateSpans[0].expression : null,
    // `$`${agent} -p ${q}``: the first word is that of the value.
    words: words[0] === '' ? [null, ...words.slice(1)] : words,
  };
}

/** The command that an array or a template writes out itself. */
function ownCommand(n: ts.Node): AgentCommand | null {
  const { words = [] } = written(n) ?? {};
  return isAgent(words[0]) && asksAgent(words)
    ? { names: [words[0]], words }
    : null;
}

/** The name of a call that starts a program, whatever it is given. */
const STARTS_PROGRAM = /spawn|exec|fork/i;

/** What starts the program that is written at `n`: `spawn`, or `$`. */
function startedBy(n: ts.Node): string | null {
  if (ts.isTaggedTemplateExpression(n)) return '$';
  const call = ts.isCallExpression(n) ? n : n.parent;
  const name = ts.isCallExpression(call) ? nameOf(call.expression) : '';
  return STARTS_PROGRAM.test(name) ? name : null;
}

type Reader = ReturnType<typeof writtenValues>;

/** Whether the code does not tell all of a list of arguments. A word of its own
 * that is not written, as the prompt in `['-p', q]`, is no part of a list. */
function isOpenList(e: ts.Expression, read: Reader): boolean {
  const x = unwrap(e);
  if (ts.isFunctionLike(x)) return false;
  if (ts.isArrayLiteralExpression(x))
    return x.elements.some(
      (item) => ts.isSpreadElement(item) && isOpenList(item.expression, read)
    );
  return read
    .valuesOf(x)
    .some((v) =>
      v === null || typeof v === 'string'
        ? v === null
        : ts.isArrayLiteralExpression(v) && isOpenList(v, read)
    );
}

const isCommand = (c: AgentCommand | 'unread' | null) =>
  c !== null && c !== 'unread';

/** What `n` runs: an agent command, or `'unread'` when it starts a program and
 * the code does not tell that it is an agent, or whether it asks one. */
function commandAt(
  n: ts.Node,
  sources: Sources,
  seen = new Set<ts.Node>()
): AgentCommand | 'unread' | null {
  if (seen.has(n)) return null;
  seen.add(n);
  const own = ownCommand(n);
  if (own) return own;
  const made = written(n);
  if (made) {
    if (!made.first || made.words[0] !== null || !asksAgent(made.words))
      return null;
    const programs = writtenValues(sources).valuesOf(made.first);
    const names = agentsIn(programs);
    if (names.length) return { names, words: made.words };
    return programs.includes(null) && startedBy(n) ? 'unread' : null;
  }
  if (!ts.isCallExpression(n) || n.arguments.length < 2) return null;
  const [program, list] = n.arguments;
  const name = literal(program);
  if (name !== null && !isAgent(name)) return null;
  const starts = startedBy(n) !== null;
  const array = valueOf(list);
  if (
    !starts &&
    !(
      ts.isArrayLiteralExpression(array) &&
      asksAgent(array.elements.map(literal))
    )
  )
    return null;
  const read = writtenValues(sources);
  const words = read
    .itemsOf(list)
    .map((v) => (typeof v === 'string' ? v : null));
  const programs = read.valuesOf(program);
  const names = agentsIn(programs);
  if (!names.length && !programs.includes(null)) return null;
  // `spawn(cmd[0], cmd.slice(1))`: the list is found by itself, and so is the
  // call `run('claude', ['-p', q])` of a helper that starts what it gets.
  const others = [...read.lists, ...read.calls];
  if (others.some((o) => isCommand(commandAt(o, sources, seen)))) return null;
  if (asksAgent(words)) {
    if (names.length) return { names, words };
    return starts ? 'unread' : null;
  }
  // `claude mcp add …` asks the agent nothing.
  const isTask = words[0] && !words[0].startsWith('-');
  return names.length && starts && !isTask && isOpenList(list, read)
    ? 'unread'
    : null;
}

const isMixed = oncePer((list: ts.ArrayLiteralExpression) =>
  list.elements.some((e) => !ownCommand(e))
);

/** Whether `n` is one of a list of commands and asks its agent nothing:
 * `[['ollama', 'run'], ['docker', 'run']]`. A list of agents only may be there
 * to start each. */
const isSuggestion = (n: ts.Node, words: (string | null)[]) =>
  ts.isArrayLiteralExpression(n) &&
  ts.isArrayLiteralExpression(n.parent) &&
  PROMPT_ARGS.has(words.at(-1) ?? '') &&
  isMixed(n.parent);

/** Whether a file writes the name of an agent as a text. */
const namesAgent = oncePer((sf: ts.SourceFile): boolean => {
  const has = (n: ts.Node): boolean =>
    (ts.isStringLiteralLike(n) && isAgent(n.text)) ||
    (ts.forEachChild(n, has) ?? false);
  return has(sf);
});

const onlyFile = oncePer(
  (sf: ts.SourceFile): Sources => new Map([[sf.fileName, sf]])
);

const readCommands = oncePer((sources: Sources) =>
  oncePer((sf: ts.SourceFile) => {
    const commands: {
      cli: string;
      words: AgentCommand['words'];
      node: ts.Node;
    }[] = [];
    const unread = new Set<string>();
    const startsNothing = ![
      ...callsOf(sf).map((c) => c.callee),
      ...importsOf(sf).map((i) => i.specifier),
    ].some((name) => STARTS.test(name));
    const visit = (node: ts.Node): void => {
      const command = commandAt(node, sources);
      if (command === 'unread') unread.add(startedBy(node)!);
      else if (command && !(startsNothing && isSuggestion(node, command.words)))
        commands.push({
          cli: command.names.join('/'),
          words: command.words,
          node,
        });
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return { commands, unread: [...unread] };
  })
);

/** The agent commands of a file, in source order. */
export const agentCommandsOf = (
  sf: ts.SourceFile,
  sources: Sources = onlyFile(sf)
) => readCommands(sources)(sf).commands;

/** The calls of a file that may start an agent which was not found: the file, or
 * one that it imports, names an agent. */
export function unreadCommandsOf(
  sf: ts.SourceFile,
  sources: Sources
): readonly string[] {
  const { commands, unread } = readCommands(sources)(sf);
  if (commands.length || !unread.length) return [];
  const near = codeImportsOf(sf).flatMap((specifier) => {
    const file = resolveImport({
      from: sf.fileName,
      specifier,
      files: sources,
    });
    return sources.get(file ?? '') ?? [];
  });
  return [sf, ...near].some(namesAgent) ? unread : [];
}
