/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { lineOf, objectKeys, oncePer, unwrap } from './ast';
import { regionsOf, SCHEMA_CHECKS } from './checks';
import { declarationOf } from './classify-provider';
import { contextBudget, type InputOptions } from './input-limits';
import type { Touchpoint } from './inventory-schema';
import { importOf, isPackage } from './trace-client';
import { onlyValueOf } from './variables';

type Evidence = Touchpoint['safeguardEvidence'][number];

const REPAIR_KEYS = ['experimental_repairText', 'experimental_repairToolCall'];
const RETRY_WRAPPERS = new Set(['pRetry', 'retry', 'withRetry', 'backoff']);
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

/** What `callsBehind` found for the value of a variable, by the steps that were
 * left. */
const behindValue = oncePer(
  (_: ts.Expression) => new Map<number, readonly ts.CallExpression[]>()
);
/** One value does not come from more calls than this in real code. */
const MAX_CALLS = 100;

/** What a call says about itself, beside its answer. */
const ABOUT = new Set(
  (
    'usage totalUsage finishReason finish_reason stop_reason warnings headers ' +
    'providerMetadata pid status statusText signal stderr exitCode killed connected'
  ).split(' ')
);
/** The names that take one of these out of a result. */
const aboutNames = oncePer(
  (d: ts.VariableDeclaration) =>
    new Set(
      ts.isObjectBindingPattern(d.name)
        ? d.name.elements
            .filter((e) => ABOUT.has((e.propertyName ?? e.name).getText()))
            .map((e) => e.name.getText())
        : []
    )
);

/** `String(x)`, the global one. */
const isTextOf = ({ expression: e }: ts.CallExpression) =>
  ts.isIdentifier(e) && e.text === 'String' && declarationOf(e) === undefined;

/** The calls whose own result `e` is read from: through the variable one
 * initialises (resolved by scope, so a shadowing local does not count), a
 * property, an element or a method, `JSON.parse`, `String`, a fallback (`?? '{}'`, `||`,
 * a condition), or a variable whose one value holds one. */
export function callsBehind(
  e: ts.Expression,
  steps = MAX_STEPS
): readonly ts.CallExpression[] {
  const x = unwrap(e);
  if (ts.isPropertyAccessExpression(x) && ABOUT.has(x.name.text)) return [];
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
  if (!d || aboutNames(d).has(x.text)) return [];
  const value = onlyValueOf(d, x.text, { mayStartEmpty: true });
  if (value) {
    const known = behindValue(value);
    const all = known.get(steps) ?? [...new Set(callsBehind(value, steps - 1))];
    const calls = all.length > MAX_CALLS ? [] : all;
    known.set(steps, calls);
    return calls;
  }
  const init = d.initializer && unwrap(d.initializer);
  return init && ts.isCallExpression(init) ? [init] : [];
}

/** Each call → the checks of its result inside a scope: those of a shape, and
 * `JSON.parse` or the like. Also where the result is given back as it came. */
export const resultsIn = oncePer((scope: ts.Node) => {
  const kind = <N extends ts.Node>() => new Map<ts.CallExpression, N[]>();
  const shape = kind<ts.CallExpression>();
  const format = kind<ts.CallExpression>();
  const returned = kind<ts.ReturnStatement>();
  const add = <N extends ts.Node>(
    out: Map<ts.CallExpression, N[]>,
    node: N,
    value: ts.Expression
  ) => {
    for (const call of callsBehind(value)) {
      const known = out.get(call);
      if (known) known.push(node);
      else out.set(call, [node]);
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return; // a callback is another scope
    if (ts.isReturnStatement(node) && node.expression)
      add(returned, node, node.expression);
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      SCHEMA_CHECKS.has(node.expression.name.text) &&
      node.arguments[0]
    ) {
      const [value] = node.arguments;
      if (isFormatParse(node.expression)) add(format, node, value);
      else if (regionsOf(node)) add(shape, node, value);
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return { shape, format, returned };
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
}): ts.CallExpression | null => resultsIn(scope).shape.get(call)?.[0] ?? null;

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
  const evidence = [retry, contextBudget({ call, ...options })].filter(
    (e): e is Evidence => e !== null
  );
  return {
    hasRetry: evidence.some((e) => e.safeguard === 'retry'),
    hasContextBudget: evidence.some(
      (e) => e.safeguard === 'context-budget' && !e.isPart
    ),
    safeguardEvidence: evidence,
  };
}
