/**
 * Whether a known retry (`pRetry(…)`, an own `retry(…)`) surely runs a function
 * again when it failed: nothing it gets may choose the errors, and a function of
 * the project is read. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { nameOf } from './checks';
import { declaredAs, namesIn } from './classify-provider';
import {
  errorsOf,
  type Failure,
  goesOnAfter,
  isOneTurn,
  isRound,
  nodesIn,
  setIn,
} from './goes-round';
import { isChanged, valueOf } from './options';
import { RETRY_WRAPPERS } from './result-uses';
import { isPackage, type Sources, specifierOf } from './trace-client';

/** Whether a package gave the class: `new AbortError(…)` ends a retry. */
const isOfPackage = (e: ts.Expression) => {
  const x = unwrap(e);
  if (!ts.isNewExpression(x)) return false;
  const root = ts.isPropertyAccessExpression(x.expression)
    ? x.expression.expression
    : x.expression;
  return ts.isIdentifier(root) && !!specifierOf(root);
};

/** Whether a function that a retry runs may end it: it calls what the retry
 * gave it (`bail(error)`) or gives it away, or it throws a class that is not of
 * the language. */
const mayEnd = oncePer((fn: ts.FunctionLikeDeclaration): boolean => {
  const { parent } = fn;
  const isGiven =
    ts.isCallExpression(parent) &&
    RETRY_WRAPPERS.has(nameOf(parent.expression));
  const own = new Set(fn.parameters.flatMap((p) => namesIn(p.name)));
  return nodesIn(fn, false).some((n) => {
    if (ts.isThrowStatement(n)) return isOfPackage(n.expression);
    if (!ts.isCallExpression(n)) return false;
    return [n.expression, ...(isGiven ? n.arguments : [])].some((e) => {
      const x = unwrap(e);
      return ts.isIdentifier(x) && own.has(x.text);
    });
  });
});

/** Whether every failure of `call` leaves `fn` as an error that a retry around
 * it takes as a reason to go on. */
export function reachesRetry({
  call,
  fn,
  sources,
}: {
  call: ts.Node;
  fn: ts.FunctionLikeDeclaration;
  sources: Sources;
}): boolean {
  for (let n = call; n !== fn; n = n.parent) {
    const p = n.parent;
    if (ts.isTryStatement(p) && p.tryBlock === n && p.catchClause) {
      const failure: Failure = {
        errors: errorsOf(p.catchClause.variableDeclaration),
        changed: setIn([p.catchClause.block]),
        empty: new Set(),
        isThrown: true,
        sources,
      };
      if (!isRound(p.catchClause.block, () => false, failure)) return false;
    }
    if (
      ts.isPropertyAccessExpression(p) &&
      p.expression === n &&
      p.name.text === 'catch'
    )
      return false;
  }
  return !mayEnd(fn);
}

/** How often, how long and how far apart: the options that choose no error. */
const RETRIES = /^(?:max_?)?retr(?:ies|y_?count)$/i;
const TRIES = /^(?:max|num_?of|number_?of)?_?(?:attempts|tries|times)$/i;
const DELAYS =
  /^(?:factor|multiplier|jitter|randomize|forever|unref|timeMultiple|maxRetryTime|(?:min|max|initial|starting|first|base|retry)?_?(?:delay|timeout|interval|wait|backoff)(?:_?ms)?)$/i;

/** Whether an option is a count or a delay, and lets a call run twice. */
function isPlainOption(name: string, e: ts.Expression): boolean {
  const x = valueOf(e);
  if (ts.isFunctionLike(x)) return false;
  if (DELAYS.test(name)) return true;
  const times = ts.isNumericLiteral(x) ? Number(x.text) : Infinity;
  return RETRIES.test(name) ? times > 0 : TRIES.test(name) && times > 1;
}

const optionsIn = (e: ts.ObjectLiteralExpression) =>
  e.properties.map((p) => {
    if (ts.isShorthandPropertyAssignment(p))
      return { name: p.name.text, value: p.name };
    return ts.isPropertyAssignment(p)
      ? { name: p.name.getText().replace(/['"]/g, ''), value: p.initializer }
      : null;
  });

/** Whether an argument says that a call runs once. */
function isOnce(a: ts.Expression): boolean {
  const x = valueOf(a);
  if (ts.isNumericLiteral(x)) return Number(x.text) < 2;
  return (
    ts.isObjectLiteralExpression(x) &&
    optionsIn(x).some(
      (o) =>
        !!o &&
        (RETRIES.test(o.name) || TRIES.test(o.name)) &&
        !isPlainOption(o.name, o.value)
    )
  );
}

/** Whether a known retry gets nothing beside the function that may choose the
 * errors it repeats. */
function isPlainArgument(a: ts.Expression): boolean {
  const x = valueOf(a);
  if (ts.isNumericLiteral(x)) return Number(x.text) > 0;
  if (!ts.isObjectLiteralExpression(x))
    return ts.isIdentifier(x) && (RETRIES.test(x.text) || TRIES.test(x.text));
  return (
    !isChanged(a) &&
    optionsIn(x).every((o) => !!o && isPlainOption(o.name, o.value))
  );
}

const isNamed = (e: ts.Expression | undefined, name: string) => {
  const x = e && unwrap(e);
  return !!x && ts.isIdentifier(x) && x.text === name;
};

/** Whether a function of the project runs what it gets again after every
 * failure: in a loop, by calling itself, or in its `catch`. */
function repeats({
  fn,
  index,
  sources,
  steps,
}: Step & { fn: ts.FunctionLikeDeclaration; index: number }): boolean {
  const name = fn.parameters[index]?.name.getText() ?? '';
  const own = (fn.name ?? (fn.parent as { name?: ts.Node }).name)?.getText();
  /** The call that gets the function, when it is another known retry. */
  const isGivenOn = (e: ts.Expression): boolean => {
    const call = unwrap(e);
    if (!ts.isCallExpression(call)) return false;
    const given = call.arguments.find((a) => isNamed(a, name));
    return !!given && isSureRetry({ call, given, sources, steps: steps - 1 });
  };
  const isRun = (n: ts.Node): n is ts.CallExpression =>
    ts.isCallExpression(n) && isNamed(n.expression, name);
  const runsAgain = (e: ts.Expression): boolean => {
    const x = unwrap(e);
    if (isRun(x)) return true;
    if (!ts.isCallExpression(x)) return false;
    const isOwn = x.expression.getText().replace(/^this\./, '') === own;
    return isOwn ? x.arguments.some((a) => isNamed(a, name)) : isGivenOn(x);
  };
  const ends = (block: ts.Block, errors: ReadonlySet<string>) =>
    isRound(block, () => false, {
      errors,
      changed: setIn([block]),
      empty: new Set(),
      runsAgain,
      sources,
    });
  /** What a `.catch(…)` gets. */
  const isSecondRun = (handler: ts.Expression | undefined): boolean => {
    if (!handler || isNamed(handler, name)) return !!handler;
    if (!ts.isArrowFunction(handler)) return false;
    const { body, parameters } = handler;
    return ts.isBlock(body)
      ? ends(body, errorsOf(parameters[0]))
      : runsAgain(body);
  };
  /** Whether a failure of `run`, a call of what the function got, goes round. */
  const isRepeated = (run: ts.CallExpression): boolean => {
    let isAwaited = false;
    let at: ts.TryStatement | undefined;
    for (let n: ts.Node = run; n !== fn; n = n.parent) {
      const p = n.parent;
      isAwaited ||= ts.isAwaitExpression(p);
      if (ts.isPropertyAccessExpression(p) && p.name.text === 'catch')
        return (
          ts.isCallExpression(p.parent) && isSecondRun(p.parent.arguments[0])
        );
      if (ts.isTryStatement(p) && p.tryBlock === n && p.catchClause) {
        if (!isAwaited) return false;
        at ??= p;
      }
      if (at && ts.isIterationStatement(p, false))
        return (
          !isOneTurn(p) && goesOnAfter({ at, failed: run, loop: p, sources })
        );
    }
    const caught = at?.catchClause;
    return !!caught && ends(caught.block, errorsOf(caught.variableDeclaration));
  };
  const { body } = fn;
  if (!name || !body || steps === 0) return false;
  if (!ts.isBlock(body) && isGivenOn(body as ts.Expression)) return true;
  return nodesIn(body).some(
    (n) =>
      (isRun(n) && isRepeated(n)) ||
      (ts.isReturnStatement(n) &&
        n.parent === body &&
        !!n.expression &&
        isGivenOn(n.expression))
  );
}

interface Step {
  sources: Sources;
  /** How many retries one inside the other are read. */
  steps: number;
}

/** Whether a known retry surely runs `given` again after every failure. */
export function isSureRetry({
  call,
  given,
  sources,
  steps = 3,
}: {
  call: ts.CallExpression;
  given: ts.Node;
  sources: Sources;
  steps?: number;
}): boolean {
  if (!RETRY_WRAPPERS.has(nameOf(call.expression))) return false;
  const f = unwrap(call.expression);
  const fn = functionBehind(f, sources);
  const others = call.arguments.filter((a) => a !== given);
  if (fn) {
    const index = call.arguments.indexOf(given as ts.Expression);
    return !others.some(isOnce) && repeats({ fn, index, sources, steps });
  }
  // A function of the project that is not found, or one that is made.
  if (ts.isIdentifier(f)) {
    const from = specifierOf(f);
    if (from === undefined ? declaredAs(f) !== undefined : !isPackage(from))
      return false;
  }
  return others.every(isPlainArgument);
}
