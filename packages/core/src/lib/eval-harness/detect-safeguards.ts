/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { callsOf, lineOf, objectKeys, oncePer, unwrap } from './ast';
import { bindingOf, declarationOf, namesIn } from './classify-provider';
import type { Touchpoint } from './inventory-schema';
import { optionAt } from './options';
import { importOf, isPackage } from './trace-client';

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
/** Whether a file calls a listed budget function, for whatever input. */
export const limitsInput = (sf: ts.SourceFile): boolean =>
  callsOf(sf).some((c) => BUDGET_FUNCTIONS.has(c.callee));

/** Where an SDK takes its input, and the option that sets the context size. */
export interface InputOptions {
  input: readonly string[];
  contextSize?: string;
}
const AI_SDK_INPUT: InputOptions = {
  input: ['prompt', 'messages', 'system'],
  contextSize: 'providerOptions.ollama.num_ctx',
};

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

/** Their `parse` reads a format; it does not check a shape. */
const FORMAT_PARSERS = new Set(
  (
    'JSON JSON5 json5 JSONC jsonc superjson SuperJSON devalue Date URL url path ' +
    'qs querystring YAML yaml TOML toml Papa csv marked cheerio acorn'
  ).split(' ')
);
/** By a package's or a global name: a `url` of this repository may be a
 * schema. */
export function isFormatParse({ expression: e }: ts.PropertyAccessExpression) {
  if (!ts.isIdentifier(e) || !FORMAT_PARSERS.has(e.text)) return false;
  const d = declarationOf(e);
  if (d === null) return false;
  if (!d) {
    const from = importOf(e.getSourceFile(), e.text)?.ref.specifier;
    return from === undefined || isPackage(from);
  }
  const text = d.initializer?.getText().slice(0, 100) ?? '';
  const from = /^[(\s]*(?:await\s+)?(?:require|import)\(\s*['"]([^'"]*)/.exec(
    text
  );
  return !!from && isPackage(from[1]);
}

/** How many `const` declarations are followed back to the call. */
const MAX_STEPS = 5;

const isBinary = (
  e: ts.Expression,
  ...kinds: ts.SyntaxKind[]
): e is ts.BinaryExpression =>
  ts.isBinaryExpression(e) && kinds.includes(e.operatorToken.kind);
const isFallback = (e: ts.Expression): e is ts.BinaryExpression =>
  isBinary(e, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken);

/** What `callsBehind` found for a `const`, by the steps that were left. */
const behindConst = oncePer(
  (_: ts.VariableDeclaration) => new Map<number, readonly ts.CallExpression[]>()
);

/** `String(x)`, the global one. */
const isTextOf = ({ expression: e }: ts.CallExpression) =>
  ts.isIdentifier(e) && e.text === 'String' && declarationOf(e) === undefined;

/** The calls whose own result `e` is read from: through the variable one
 * initialises (resolved by scope, so a shadowing local does not count), a
 * property, an element or a method, `JSON.parse`, `String`, a fallback (`?? '{}'`, `||`,
 * a condition), or a `const` holding one. */
function callsBehind(
  e: ts.Expression,
  steps = MAX_STEPS
): readonly ts.CallExpression[] {
  const x = unwrap(e);
  if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x))
    return callsBehind(x.expression, steps);
  if (ts.isConditionalExpression(x))
    return [x.whenTrue, x.whenFalse].flatMap((b) => callsBehind(b, steps));
  // `a && b` gives `b`, or an `a` that holds nothing.
  if (isBinary(x, ts.SyntaxKind.AmpersandAmpersandToken))
    return callsBehind(x.right, steps);
  if (isFallback(x)) {
    // `a ?? b ?? c` nests to the left: a loop, so that a long one is no crash.
    const parts: ts.Expression[] = [];
    let left: ts.Expression = x;
    for (; isFallback(left); left = unwrap(left.left)) parts.push(left.right);
    return [left, ...parts.reverse()].flatMap((b) => callsBehind(b, steps));
  }
  if (ts.isCallExpression(x)) {
    const [first] = x.arguments;
    if (first && isTextOf(x)) return callsBehind(first, steps);
    if (!ts.isPropertyAccessExpression(x.expression)) return [x];
    const from =
      isFormatParse(x.expression) && first ? first : x.expression.expression;
    return [x, ...callsBehind(from, steps)];
  }
  if (!ts.isIdentifier(x) || steps === 0) return [];
  const d = declarationOf(x);
  if (!d?.initializer) return [];
  if ((d.parent.flags & ts.NodeFlags.Const) !== 0) {
    const known = behindConst(d);
    const calls = known.get(steps) ?? [
      ...new Set(callsBehind(d.initializer, steps - 1)),
    ];
    known.set(steps, calls);
    return calls;
  }
  const init = unwrap(d.initializer);
  return ts.isCallExpression(init) ? [init] : [];
}

/** The methods of a schema that check a value. */
export const SCHEMA_CHECKS = new Set([
  'parse',
  'safeParse',
  'parseAsync',
  'safeParseAsync',
]);

const nameText = (n: ts.PropertyName) =>
  ts.isIdentifier(n) || ts.isStringLiteral(n) ? n.text : undefined;

/** How often each name is written in a part of a file. */
const nameCounts = oncePer((scope: ts.Node) => {
  const out = new Map<string, number>();
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n)) out.set(n.text, (out.get(n.text) ?? 0) + 1);
    ts.forEachChild(n, visit);
  };
  visit(scope);
  return out;
});

/** Whether a check can stop bad data: it throws in time, or its answer is
 * used. `S.safeParse(x);` alone changes nothing. */
export function stopsBadData(check: ts.CallExpression): boolean {
  const method = calleeName(check);
  let outer: ts.Node = check;
  while (ts.isExpression(outer.parent) && unwrap(outer.parent) === check)
    outer = outer.parent;
  const p = outer.parent;
  const isInTime = method === 'parseAsync' && ts.isAwaitExpression(outer);
  if (method === 'parse' || isInTime) return true;
  if (ts.isExpressionStatement(p)) return false;
  if (!ts.isVariableDeclaration(p)) return true;
  const counts = nameCounts(enclosingFunction(check) ?? check.getSourceFile());
  return namesIn(p.name).some((name) => (counts.get(name) ?? 0) > 1);
}

/** Each call → the first shape check of its result inside a scope, and the
 * first `JSON.parse` or the like of it. */
const parsesIn = oncePer((scope: ts.Node) => {
  const kind = () => ({
    out: new Map<ts.CallExpression, ts.CallExpression>(),
    done: new Set<readonly ts.CallExpression[]>(),
  });
  const shape = kind();
  const format = kind();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return; // a callback is another scope
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      SCHEMA_CHECKS.has(node.expression.name.text) &&
      node.arguments[0] &&
      stopsBadData(node)
    ) {
      const { out, done } = isFormatParse(node.expression) ? format : shape;
      const calls = callsBehind(node.arguments[0]);
      // A `const` gives the same list each time.
      if (!done.has(calls))
        for (const call of calls) if (!out.has(call)) out.set(call, node);
      done.add(calls);
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return { shape: shape.out, format: format.out };
});

/**
 * The first schema check (`.parse(x)` and the like) inside `scope` (not inside a nested
 * function) whose `x` comes from the call's own result. `JSON.parse` and the
 * like check no shape, so they never count.
 */
export const parseOfResult = ({
  scope,
  call,
}: {
  scope: ts.Node;
  call: ts.CallExpression;
}): ts.CallExpression | null => parsesIn(scope).shape.get(call) ?? null;

/** The same for a call that only reads a format, such as `JSON.parse(x)`. */
export const formatParseOfResult = ({
  scope,
  call,
}: {
  scope: ts.Node;
  call: ts.CallExpression;
}): ts.CallExpression | null => parsesIn(scope).format.get(call) ?? null;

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

/** Identifier references inside `node`; property names are not references. */
export function referencesIn(
  node: ts.Node | undefined,
  out: ts.Identifier[] = []
) {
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

const isBudgetCall = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && BUDGET_FUNCTIONS.has(calleeName(n) ?? '');

/** The calls of a listed budget function written in `n`. One in a callback
 * (`map`) limits a part, not the whole. */
function budgetCallsIn(
  n: ts.Node | undefined,
  out: ts.CallExpression[] = []
): ts.CallExpression[] {
  if (!n || ts.isFunctionLike(n)) return out;
  if (isBudgetCall(n)) out.push(n);
  ts.forEachChild(n, (c) => void budgetCallsIn(c, out));
  return out;
}

/** What limits an input in `e`: a listed budget function called in it, or a
 * `const` it reads that holds the result of one. */
function limitsIn(e: ts.Expression | undefined) {
  const held = referencesIn(e).flatMap((ref) => {
    let init = bindingOf(ref);
    const at = init?.parent;
    while (init && ts.isAwaitExpression(init)) init = init.expression;
    return init && at && isBudgetCall(init) ? [{ limit: init, at }] : [];
  });
  return [
    ...held,
    ...budgetCallsIn(e).map((limit) => ({ limit, at: limit as ts.Node })),
  ];
}

/**
 * The SDK's context-size option on the call, or a listed budget function that
 * one of the call's input options gets or that is spread into them: called
 * there, or held in a `const` of a function around the call (resolved by
 * scope). An output cap is no input budget; a call outside any function has no
 * such `const`.
 */
function contextBudget(
  sf: ts.SourceFile,
  call: ts.CallExpression,
  { input, contextSize }: InputOptions
): Evidence | null {
  const arg = call.arguments[0];
  if (contextSize && optionAt(arg, contextSize))
    return {
      safeguard: 'context-budget',
      form: 'num_ctx',
      line: lineOf(sf, call),
    };
  // The call may sit in a callback (a retry) of the function that made it.
  const around = new Set<ts.Node>();
  for (let f = enclosingFunction(call); f; f = enclosingFunction(f))
    around.add(f);
  const options =
    arg && ts.isObjectLiteralExpression(arg) ? [...arg.properties] : [];
  const lastAt = new Map(
    options.map((p, at) => [p.name && nameText(p.name), at] as const)
  );
  /** A later property wins over a spread at `at` that limits `limited`. A
   * system text is short: it takes the place of no other input. */
  const isReplaced = (at: number, limited: readonly string[]) =>
    input.some(
      (k) =>
        (lastAt.get(k) ?? -1) > at &&
        (!/^(?:system|instructions)/.test(k) || limited.includes(k))
    );
  const given = [
    ...input.map((k) => ({ e: optionAt(arg, k), at: Infinity })),
    ...options.flatMap((p, at) =>
      ts.isSpreadAssignment(p) ? [{ e: p.expression, at }] : []
    ),
  ].flatMap(({ e, at }) =>
    limitsIn(e).map((found) => ({ ...found, spread: at }))
  );
  /** In a function around the call, or outside any function in the call. */
  const isNear = (n: ts.Node) => {
    const fn = enclosingFunction(n);
    return fn ? around.has(fn) : n.pos >= call.pos && n.end <= call.end;
  };
  const own = given.find(
    ({ limit, at, spread }) =>
      isNear(at) && !isReplaced(spread, objectKeys(limit.arguments[0]))
  );
  return own
    ? {
        safeguard: 'context-budget',
        form: calleeName(own.limit)!,
        line: lineOf(sf, own.at),
      }
    : null;
}

export function detectSafeguards({
  sf,
  call,
  options = AI_SDK_INPUT,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
  options?: InputOptions;
}): Pick<Touchpoint, 'hasRetry' | 'hasContextBudget' | 'safeguardEvidence'> {
  const keys = objectKeys(call.arguments[0]);
  const repair = REPAIR_KEYS.find((k) => keys.includes(k));
  const retry: Evidence | null = repair
    ? { safeguard: 'retry', form: repair, line: lineOf(sf, call) }
    : (retryWrapper(sf, call) ?? loopRetry(sf, call));
  const evidence = [retry, contextBudget(sf, call, options)].filter(
    (e): e is Evidence => e !== null
  );
  return {
    hasRetry: evidence.some((e) => e.safeguard === 'retry'),
    hasContextBudget: evidence.some((e) => e.safeguard === 'context-budget'),
    safeguardEvidence: evidence,
  };
}
