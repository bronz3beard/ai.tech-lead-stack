/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { lineOf, objectKeys } from './ast';
import { bindingOf } from './classify-provider';
import type { Touchpoint } from './inventory-schema';

type Evidence = Touchpoint['safeguardEvidence'][number];

const REPAIR_KEYS = ['experimental_repairText', 'experimental_repairToolCall'];
const RETRY_WRAPPERS = new Set(['pRetry', 'retry', 'withRetry', 'backoff']);
const BUDGET_FUNCTIONS = new Set([
  'countTokens',
  'estimateTokens',
  'truncate',
  'truncateToTokens',
  'trimToBudget',
  'fitToContext',
  'capJson',
]);
const INPUT_KEYS = ['prompt', 'messages', 'system'];

const calleeName = (call: ts.CallExpression) => {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) ? e.name.text : null;
};

/** (c) The call sits in a callback passed to a retry wrapper. */
function retryWrapper(
  sf: ts.SourceFile,
  call: ts.CallExpression
): Evidence | null {
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    if (
      ts.isFunctionLike(n) &&
      ts.isCallExpression(p) &&
      p.arguments.includes(n as ts.Expression)
    ) {
      const name = calleeName(p);
      if (name && RETRY_WRAPPERS.has(name))
        return { safeguard: 'retry', form: name, line: lineOf(sf, p) };
    }
  }
  return null;
}

const isLoop = (n: ts.Node): n is ts.IterationStatement =>
  ts.isForStatement(n) ||
  ts.isForInStatement(n) ||
  ts.isForOfStatement(n) ||
  ts.isWhileStatement(n) ||
  ts.isDoStatement(n);

/** Names bound by `const r = await call(…)` or `const { a, b } = await call(…)`. */
function resultNames(call: ts.CallExpression): Set<string> {
  let n: ts.Node = call;
  while (
    ts.isAwaitExpression(n.parent) ||
    ts.isParenthesizedExpression(n.parent)
  )
    n = n.parent;
  const d = n.parent;
  if (!ts.isVariableDeclaration(d) || d.initializer !== n) return new Set();
  const names = new Set<string>();
  const collect = (b: ts.BindingName): void => {
    if (ts.isIdentifier(b)) names.add(b.text);
    else b.elements.forEach((e) => ts.isBindingElement(e) && collect(e.name));
  };
  collect(d.name);
  return names;
}

/** The root identifier of `x` or `x.a.b`. */
const rootName = (e: ts.Expression): string | null =>
  ts.isIdentifier(e)
    ? e.text
    : ts.isPropertyAccessExpression(e)
      ? rootName(e.expression)
      : null;

/**
 * The first `.parse(x)` / `.safeParse(x)` inside `scope` (not inside a nested
 * function) whose `x` is a name bound by the call's own declaration, or a
 * property of it.
 */
export function parseOfResult({
  scope,
  call,
}: {
  scope: ts.Node;
  call: ts.CallExpression;
}): ts.CallExpression | null {
  const names = resultNames(call);
  let parse: ts.CallExpression | null = null;
  const visit = (node: ts.Node): void => {
    if (parse || ts.isFunctionLike(node)) return; // a callback is another scope
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ['parse', 'safeParse'].includes(node.expression.name.text) &&
      node.arguments[0] &&
      names.has(rootName(node.arguments[0]) ?? '')
    )
      parse = node;
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return parse;
}

/**
 * (b) The nearest loop around the call, inside the same function, either has a
 * `try … catch` around the call or parses the call's own result.
 */
function loopRetry(
  sf: ts.SourceFile,
  call: ts.CallExpression
): Evidence | null {
  let tryAround: ts.TryStatement | null = null;
  let loop: ts.IterationStatement | null = null;
  for (let n: ts.Node = call; n.parent && !ts.isFunctionLike(n); n = n.parent) {
    const p = n.parent;
    if (ts.isTryStatement(p) && p.tryBlock === n && p.catchClause)
      tryAround ??= p;
    if (isLoop(p)) {
      loop = p;
      break;
    }
  }
  if (!loop) return null;
  if (tryAround)
    return {
      safeguard: 'retry',
      form: 'loop-try',
      line: lineOf(sf, tryAround),
    };
  const parse = parseOfResult({ scope: loop.statement, call });
  return parse
    ? { safeguard: 'retry', form: 'loop-parse', line: lineOf(sf, parse) }
    : null;
}

/** `obj.name` when `obj` is an object literal with that property. */
const prop = (obj: ts.Node | undefined, name: string) =>
  obj && ts.isObjectLiteralExpression(obj)
    ? obj.properties.find(
        (p): p is ts.PropertyAssignment =>
          ts.isPropertyAssignment(p) && p.name.getText() === name
      )?.initializer
    : undefined;

/** Identifier references inside `node`; property names are not references. */
function referencesIn(node: ts.Node | undefined, out: ts.Identifier[] = []) {
  if (!node) return out;
  const p = node.parent;
  const isName =
    (ts.isPropertyAccessExpression(p) || ts.isPropertyAssignment(p)) &&
    p.name === node;
  if (ts.isIdentifier(node) && !isName) out.push(node);
  ts.forEachChild(node, (c) => void referencesIn(c, out));
  return out;
}

export const enclosingFunction = (n: ts.Node) => {
  let f = n.parent;
  while (f && !ts.isFunctionLike(f)) f = f.parent;
  return f;
};

/**
 * `providerOptions.ollama.num_ctx` on the call, or a `const` of the enclosing
 * function (resolved by scope), initialised by a listed budget function and
 * read by the call's `prompt`, `messages` or `system`. `maxOutputTokens` caps
 * output, not input; a call outside any function has no such `const`.
 */
function contextBudget(
  sf: ts.SourceFile,
  call: ts.CallExpression
): Evidence | null {
  const arg = call.arguments[0];
  if (prop(prop(prop(arg, 'providerOptions'), 'ollama'), 'num_ctx'))
    return {
      safeguard: 'context-budget',
      form: 'num_ctx',
      line: lineOf(sf, call),
    };
  const fn = enclosingFunction(call);
  if (!fn) return null;
  for (const ref of INPUT_KEYS.flatMap((k) => referencesIn(prop(arg, k)))) {
    let init = bindingOf(ref);
    if (!init || enclosingFunction(init) !== fn) continue;
    const declaration = init.parent;
    while (ts.isAwaitExpression(init)) init = init.expression;
    const name = ts.isCallExpression(init) ? calleeName(init) : null;
    if (name && BUDGET_FUNCTIONS.has(name))
      return {
        safeguard: 'context-budget',
        form: name,
        line: lineOf(sf, declaration),
      };
  }
  return null;
}

export function detectSafeguards({
  sf,
  call,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
}): Pick<Touchpoint, 'hasRetry' | 'hasContextBudget' | 'safeguardEvidence'> {
  const keys = objectKeys(call.arguments[0]);
  const repair = REPAIR_KEYS.find((k) => keys.includes(k));
  const retry: Evidence | null = repair
    ? { safeguard: 'retry', form: repair, line: lineOf(sf, call) }
    : (retryWrapper(sf, call) ?? loopRetry(sf, call));
  const evidence = [retry, contextBudget(sf, call)].filter(
    (e): e is Evidence => e !== null
  );
  return {
    hasRetry: evidence.some((e) => e.safeguard === 'retry'),
    hasContextBudget: evidence.some((e) => e.safeguard === 'context-budget'),
    safeguardEvidence: evidence,
  };
}
