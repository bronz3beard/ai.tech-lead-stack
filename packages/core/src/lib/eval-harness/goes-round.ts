/**
 * Whether a call that failed surely runs again: every way from the failure has
 * to go round, whatever the error was. A condition that chooses errors, or
 * something that cannot be read, may leave out the bad answers. TypeScript AST
 * only, pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { globalName, isLog } from './checks';
import { namesIn } from './classify-provider';
import { valueOf } from './options';
import type { Sources } from './trace-client';
import { isAssignment } from './variables';

/** What is known when a call failed. */
export interface Failure {
  /** The names of the error. */
  errors: ReadonlySet<string>;
  /** What gets a value in the code that runs then: it may tell the error. */
  changed: ReadonlySet<string>;
  /** What has no value yet, for only a good answer gives it one. */
  empty: ReadonlySet<string>;
  /** The check that said no. */
  check?: ts.CallExpression;
  /** Whether a `continue` and a `throw` go round. */
  isLoop?: boolean;
  isThrown?: boolean;
  runsAgain?: (e: ts.Expression) => boolean;
  sources: Sources;
  /** How many statements are still read. */
  steps: { left: number };
}
/** What is not said is not known. */
export const failureOf = (
  known: Partial<Failure> & { sources: Sources }
): Failure => ({
  errors: new Set(),
  changed: new Set(),
  empty: new Set(),
  steps: { left: 1000 },
  ...known,
});

/** Every node in `root`, without the functions in it when `isOwn`. */
export function nodesIn(root: ts.Node, isOwn = true): ts.Node[] {
  const out: ts.Node[] = [];
  const todo = [root];
  for (let n = todo.pop(); n; n = todo.pop()) {
    out.push(n);
    ts.forEachChild(n, (c) => {
      if (!isOwn || !ts.isFunctionLike(c)) todo.push(c);
    });
  }
  return out;
}

const names = (root: ts.Node, name: string) =>
  nodesIn(root, false).some((n) => ts.isIdentifier(n) && n.text === name);

/** What code sets, but not one more or less of itself: `tries = tries + 1`. */
export const setIn = (roots: readonly ts.Node[], from = 0) =>
  new Set(
    roots
      .flatMap((r) => nodesIn(r))
      .filter((n) => n.end >= from)
      .flatMap((n) => {
        if (ts.isVariableDeclaration(n)) return namesIn(n.name);
        if (!isAssignment(n) || n.operatorToken.getText() !== '=') return [];
        const left = n.left.getText();
        return ts.isIdentifier(n.left) && names(n.right, left) ? [] : [left];
      })
  );

/** What a file counts: `i++`, `--left`, `tries += 1`. */
const countersOf = oncePer((sf: ts.SourceFile) => {
  const out = new Set<string>();
  for (const n of nodesIn(sf, false)) {
    if (ts.isPostfixUnaryExpression(n)) out.add(n.operand.getText());
    if (ts.isPrefixUnaryExpression(n) && /^(?:\+\+|--)/.test(n.getText()))
      out.add(n.operand.getText());
    if (ts.isBinaryExpression(n) && /^[-+]=$/.test(n.operatorToken.getText()))
      out.add(n.left.getText());
  }
  return out;
});

/** A number that says nothing about the error: a count, a limit, the time. */
function isNumber(e: ts.Expression, failure: Failure): boolean {
  const x = unwrap(e);
  if (ts.isNumericLiteral(x)) return true;
  if (ts.isPrefixUnaryExpression(x) || ts.isPostfixUnaryExpression(x))
    return isNumber(x.operand, failure);
  if (ts.isBinaryExpression(x))
    return (
      /^[-+*/%]$/.test(x.operatorToken.getText()) &&
      isNumber(x.left, failure) &&
      isNumber(x.right, failure)
    );
  if (ts.isCallExpression(x)) return globalName(x) === 'Date.now';
  let root = x;
  while (ts.isPropertyAccessExpression(root)) {
    if (failure.changed.has(root.getText())) return false;
    root = unwrap(root.expression);
  }
  return (
    root.kind === ts.SyntaxKind.ThisKeyword ||
    (ts.isIdentifier(root) &&
      !failure.errors.has(root.text) &&
      !failure.changed.has(root.text) &&
      !failure.empty.has(root.text))
  );
}

/** `i === 2`, `++tries >= max`: only how often it ran decides. */
function isCount(e: ts.Expression, failure: Failure): boolean {
  const x = unwrap(e);
  if (!ts.isBinaryExpression(x)) return false;
  const { left, right } = x;
  const op = x.operatorToken.getText();
  if (op === '||' || op === '&&')
    return isCount(left, failure) && isCount(right, failure);
  if (!isNumber(left, failure) || !isNumber(right, failure)) return false;
  if (/^[<>]=?$/.test(op)) return true;
  const counters = countersOf(x.getSourceFile());
  return (
    /^[!=]==?$/.test(op) &&
    [left, right].some(
      (s) => ts.isNumericLiteral(unwrap(s)) || counters.has(s.getText())
    )
  );
}

/** What a condition gives after the failure, when that is known. */
function answerOf(e: ts.Expression, failure: Failure): boolean | undefined {
  const x = unwrap(e);
  const { check, empty } = failure;
  if (ts.isIdentifier(x)) return empty.has(x.text) ? false : undefined;
  if (ts.isPrefixUnaryExpression(x)) {
    const answer = answerOf(x.operand, failure);
    const isNot = x.operator === ts.SyntaxKind.ExclamationToken;
    return isNot && answer !== undefined ? !answer : undefined;
  }
  if (ts.isBinaryExpression(x)) {
    const op = x.operatorToken.getText();
    if (op !== '||' && op !== '&&') return undefined;
    const [a, b] = [x.left, x.right].map((s) => answerOf(s, failure));
    const ends = op === '||';
    if (a === ends || b === ends) return ends;
    return a === undefined || b === undefined ? undefined : !ends;
  }
  if (!check || !ts.isPropertyAccessExpression(x)) return undefined;
  const of = unwrap(x.expression);
  if (of !== check && !(ts.isIdentifier(of) && valueOf(of) === check))
    return undefined;
  return { success: false, data: false, error: true }[x.name.text];
}

/** `assertRetryable(error)`: a function that gets the error may throw it. */
function mayThrow(s: ts.Statement, { errors, sources }: Failure): boolean {
  if (!ts.isExpressionStatement(s)) return false;
  if (isAssignment(s.expression)) return false;
  return nodesIn(s).some((n) => {
    if (!ts.isCallExpression(n)) return false;
    const { expression: f, arguments: given } = n;
    const getsError = given.some((a) =>
      [...errors].some((name) => names(a, name))
    );
    if (!getsError || isLog(n)) return false;
    const fn = functionBehind(f, sources);
    return !fn || nodesIn(fn).some(ts.isThrowStatement);
  });
}

const mayLeave = (root: ts.Node) =>
  nodesIn(root).some(
    (n) =>
      ts.isReturnStatement(n) ||
      ts.isThrowStatement(n) ||
      ts.isBreakOrContinueStatement(n)
  );

/** Whether every way through `s`, and then through what comes `after` it, goes
 * round. Only a count may let one end. */
export function isRound(
  s: ts.Statement,
  after: () => boolean,
  failure: Failure
): boolean {
  if (failure.steps.left-- <= 0) return false;
  if (ts.isBlock(s)) return areRound(s.statements, after, failure);
  if (ts.isIfStatement(s)) {
    const then = () => isRound(s.thenStatement, after, failure);
    const other = () =>
      s.elseStatement ? isRound(s.elseStatement, after, failure) : after();
    if (isCount(s.expression, failure)) return then() || other();
    const answer = answerOf(s.expression, failure);
    if (answer !== undefined) return answer ? then() : other();
    return then() && other();
  }
  if (ts.isReturnStatement(s))
    return !!s.expression && !!failure.runsAgain?.(s.expression);
  if (ts.isThrowStatement(s)) return !!failure.isThrown;
  if (ts.isContinueStatement(s)) return !!failure.isLoop && !s.label;
  if (mayLeave(s) || mayThrow(s, failure)) return false;
  return after();
}

/** The same for one statement after the other. */
function areRound(
  list: readonly ts.Statement[],
  end: () => boolean,
  failure: Failure
): boolean {
  // Each rest is read once, for two branches may lead to it.
  const first = list.reduceRight<() => boolean>((after, s) => {
    let is: boolean | undefined;
    return () => (is ??= isRound(s, after, failure));
  }, end);
  return first();
}

/** What runs after `n`, up to the next turn of the loop. */
function nextTurn(
  n: ts.Node,
  loop: ts.IterationStatement,
  failure: Failure
): () => boolean {
  if (n === loop.statement) return () => true;
  const p = n.parent;
  if (ts.isBlock(p) && !ts.isFunctionLike(p.parent)) {
    const rest = p.statements.slice(p.statements.indexOf(n as never) + 1);
    return () => areRound(rest, nextTurn(p, loop, failure), failure);
  }
  if (ts.isIfStatement(p) || ts.isTryStatement(p) || ts.isCatchClause(p))
    return nextTurn(p, loop, failure);
  return () => false;
}

export const errorsOf = (
  v: ts.VariableDeclaration | ts.ParameterDeclaration | undefined
) => new Set(v ? namesIn(v.name) : []);

/** Whether a loop goes on whatever made its `try` fail. */
export function goesOnAfter({
  at,
  failed,
  loop,
  sources,
}: {
  at: ts.TryStatement;
  /** What failed in it. */
  failed: ts.CallExpression;
  loop: ts.IterationStatement;
  sources: Sources;
}): boolean {
  const caught = at.catchClause!;
  const rest = ts.isBlock(loop.statement)
    ? loop.statement.statements.filter((s) => s.pos >= at.end)
    : [];
  const changed = setIn([caught.block, ...rest]);
  const good = setIn([at.tryBlock], failed.end);
  const failure = failureOf({
    errors: errorsOf(caught.variableDeclaration),
    changed,
    empty: new Set([...good].filter((name) => !changed.has(name))),
    isLoop: true,
    sources,
  });
  const head = ts.isForStatement(loop)
    ? loop.condition
    : (loop as ts.WhileStatement).expression;
  // `while (again)`, and `if (last.status !== 429) throw last` in the next turn.
  const asked = nodesIn(loop.statement).filter(
    (n): n is ts.IfStatement =>
      ts.isIfStatement(n) && n.end <= at.pos && mayLeave(n)
  );
  const asks = [head, ...asked.map((n) => n.expression)];
  if (asks.some((e) => e && [...changed].some((name) => names(e, name))))
    return false;
  if (at.finallyBlock && mayLeave(at.finallyBlock)) return false;
  return isRound(caught.block, nextTurn(at, loop, failure), failure);
}

/** Whether a loop goes on when a check that does not throw said no. */
export function goesOnUnless({
  check,
  loop,
  sources,
}: {
  check: ts.CallExpression;
  loop: ts.IterationStatement;
  sources: Sources;
}): boolean {
  let s: ts.Node = check;
  while (!ts.isStatement(s)) s = s.parent;
  const to = ts.isVariableStatement(s)
    ? s.declarationList.declarations[0].name
    : undefined;
  // `const { success, data } = S.safeParse(x)`
  const parts = to && ts.isObjectBindingPattern(to) ? to.elements : [];
  const failure = failureOf({
    empty: new Set(
      parts
        .filter((p) =>
          /^(?:success|data)$/.test((p.propertyName ?? p.name).getText())
        )
        .map((p) => p.name.getText())
    ),
    check,
    isLoop: true,
    sources,
  });
  return isRound(s, nextTurn(s, loop, failure), failure);
}

/** One turn is no second try. */
export const isOneTurn = (loop: ts.IterationStatement) =>
  ts.isForStatement(loop) && /<\s*1$/.test(loop.condition?.getText() ?? '');
