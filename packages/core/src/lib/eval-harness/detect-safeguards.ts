/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { lineOf, objectKeys, oncePer, unwrap } from './ast';
import { leaves, nameOf } from './checks';
import { contextBudget, type InputOptions } from './input-limits';
import type { Touchpoint } from './inventory-schema';
import { parseOfResult, RETRY_WRAPPERS } from './result-uses';
import type { Sources } from './trace-client';

type Evidence = Touchpoint['safeguardEvidence'][number];

/** A retry, and whether it surely runs the call again. */
interface Found {
  form: string;
  at: ts.Node;
  isSure: boolean;
}

const REPAIR_KEYS = ['experimental_repairText', 'experimental_repairToolCall'];
const AI_SDK_INPUT: InputOptions = {
  input: ['prompt', 'messages', 'system'],
  contextSize: 'providerOptions.ollama.num_ctx',
};

/** Where the code in `root`, without the functions there, waits or leaves. */
const stepsIn = oncePer((root: ts.Node): ts.Node[] => {
  const out: ts.Node[] = [];
  const todo = [root];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (
      ts.isAwaitExpression(n) ||
      ts.isForOfStatement(n) ||
      ts.isReturnStatement(n) ||
      ts.isBreakStatement(n)
    )
      out.push(n);
    ts.forEachChild(n, (c) => {
      if (!ts.isFunctionLike(c)) todo.push(c);
    });
  }
  return out;
});

/** `streamText(…)`, `client.messages.stream(…)`, `create({ stream: true })`. */
function isStream(call: ts.CallExpression): boolean {
  const [options] = call.arguments;
  return (
    /^stream|Stream$/.test(nameOf(call.expression)) ||
    (!!options &&
      ts.isObjectLiteralExpression(options) &&
      options.properties.some(
        (p) =>
          p.name?.getText() === 'stream' &&
          !(ts.isPropertyAssignment(p) && p.initializer.getText() === 'false')
      ))
  );
}

/** What a stream gives when it is complete; it fails when the stream did. */
const WHOLE = /^(?:text|object|output|final[A-Z]\w*)$/;

/** Whether `code` waits for the whole answer of a call. A streamed one fails
 * while it is read, which may be long after the call. */
function isComplete(call: ts.CallExpression, code: ts.Node): boolean {
  if (!isStream(call)) return true;
  let at: ts.Node = call;
  while (ts.isExpression(at.parent) && unwrap(at.parent) === call)
    at = at.parent;
  const name = ts.isVariableDeclaration(at.parent) ? at.parent.name : null;
  const isAnswer = (e: ts.Expression) =>
    unwrap(e) === call || (!!name && unwrap(e).getText() === name.getText());
  const wholes = (name && ts.isObjectBindingPattern(name) ? name.elements : [])
    .filter((e) => WHOLE.test((e.propertyName ?? e.name).getText()))
    .map((e) => e.name.getText());
  const isWhole = (n: ts.Node) => {
    if (ts.isForOfStatement(n))
      return !!n.awaitModifier && isAnswer(n.expression);
    if (!ts.isAwaitExpression(n)) return false;
    const given = unwrap(n);
    const e = ts.isCallExpression(given) ? unwrap(given.expression) : given;
    return ts.isPropertyAccessExpression(e)
      ? WHOLE.test(e.name.text) && isAnswer(e.expression)
      : wholes.includes(e.getText());
  };
  return stepsIn(code).some(isWhole);
}

/** (c) The call sits in a callback passed to a retry wrapper. */
function retryWrapper(call: ts.CallExpression): Found | null {
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    if (
      ts.isFunctionLike(n) &&
      ts.isCallExpression(p) &&
      p.arguments.includes(n as ts.Expression)
    ) {
      const form = nameOf(p.expression);
      if (RETRY_WRAPPERS.has(form))
        return { form, at: p, isSure: isComplete(call, n) };
    }
  }
  return null;
}

/** The nearest `try` with a `catch` around `n`, inside `loop`. */
function tryAround(n: ts.Node, loop: ts.Node): ts.TryStatement | null {
  for (let x = n; x.parent && x.parent !== loop; x = x.parent) {
    const p = x.parent;
    if (ts.isTryStatement(p) && p.tryBlock === x && p.catchClause) return p;
  }
  return null;
}

/** After a failure in it, the loop begins again. */
function goesOn({ catchClause }: ts.TryStatement): boolean {
  const last = catchClause!.block.statements.at(-1);
  return !last || ts.isContinueStatement(last) || !leaves(last);
}

/**
 * (b) The nearest loop around the call, inside the same function, either has a
 * `try … catch` around the call or parses the call's own result. It is surely a
 * retry only when a success ends it and a failure does not: a loop over data
 * goes on after both.
 */
function loopRetry(call: ts.CallExpression, sources: Sources): Found | null {
  let loop: ts.Node = call;
  while (!ts.isIterationStatement(loop, false)) {
    if (!loop.parent || ts.isFunctionLike(loop)) return null;
    loop = loop.parent;
  }
  const own = tryAround(call, loop);
  const parse = own
    ? null
    : parseOfResult({ scope: loop.statement, call, sources });
  const at = own ?? parse;
  if (!at) return null;
  const around = own ?? tryAround(at, loop);
  const isEnd = (n: ts.Node) =>
    (ts.isReturnStatement(n) || ts.isBreakStatement(n)) &&
    n.end >= call.end &&
    !(around && n.pos >= around.catchClause!.pos && n.end <= around.end);
  const isSure =
    (around
      ? goesOn(around)
      : parse !== null && nameOf(parse.expression).startsWith('safe')) &&
    stepsIn(loop.statement).some(isEnd) &&
    (own === null || isComplete(call, own.tryBlock));
  return { form: own ? 'loop-try' : 'loop-parse', at, isSure };
}

export function detectSafeguards({
  sf,
  call,
  options = AI_SDK_INPUT,
  sources = new Map(),
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
  options?: InputOptions;
  sources?: Sources;
}): Pick<Touchpoint, 'hasRetry' | 'hasContextBudget' | 'safeguardEvidence'> {
  const keys = objectKeys(call.arguments[0]);
  const repair = REPAIR_KEYS.find((k) => keys.includes(k));
  const retry = repair
    ? { form: repair, at: call, isSure: true }
    : (retryWrapper(call) ?? loopRetry(call, sources));
  const evidence = [
    retry && {
      safeguard: 'retry' as const,
      form: retry.form,
      line: lineOf(sf, retry.at),
      ...(!retry.isSure && { isPart: true as const }),
    },
    contextBudget({ call, sources, ...options }),
  ].filter((e): e is Evidence => e !== null);
  return {
    hasRetry: retry?.isSure ?? false,
    hasContextBudget: evidence.some(
      (e) => e.safeguard === 'context-budget' && !e.isPart
    ),
    safeguardEvidence: evidence,
  };
}
