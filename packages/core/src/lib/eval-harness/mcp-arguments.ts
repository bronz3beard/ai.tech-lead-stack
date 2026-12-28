/**
 * What an MCP server does with the arguments of a tool call: checked with a
 * schema, read as they came, or passed on. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { lineOf, unwrap } from './ast';
import { type Callee, calleesIn, isFunction } from './callees';
import type { Control } from './detect-controls';
import { callAt } from './detect-direct-calls';
import {
  isFormatParse,
  SCHEMA_CHECKS,
  stopsBadData,
} from './detect-safeguards';
import { reachedFrom } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';

/** The properties that lead from a value to the arguments; none left: the
 * value is the arguments. */
type Rest = readonly string[];
const REQUEST: Rest = ['params', 'arguments'];

/** A function, and which of its parameters holds the arguments. */
export interface Handler {
  fn: ts.FunctionLikeDeclaration;
  at: number;
  rest: Rest;
}

export interface Reading {
  /** The whole value goes to a check of a schema (`.parse`, `.safeParse`). */
  checked: boolean;
  /** A property is read where no such check was made. */
  read: boolean;
  /** Used in a way that is not followed (put in an object, returned). */
  lost: boolean;
  passed: Passed[];
}

/** A call that gets the arguments: `to` is what it calls. */
interface Passed {
  callee: string | null;
  to: ts.Expression;
  at: number;
  rest: Rest;
}

/** The callback of `setRequestHandler(CallToolRequestSchema, …)`. */
export function handlerOf(call: ts.CallExpression): Handler | null {
  const fn = call.arguments[1];
  return fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
    ? { fn, at: 0, rest: REQUEST }
    : null;
}

const isOr = (n: ts.Node): n is ts.BinaryExpression =>
  ts.isBinaryExpression(n) &&
  [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(
    n.operatorToken.kind
  );

/** `a.name`, `{ name: … }`, `{ name: x } = …`: a name, not a use of a value. */
const isName = (n: ts.Node) => {
  const p = n.parent as { name?: ts.Node; propertyName?: ts.Node };
  return (
    !ts.isShorthandPropertyAssignment(n.parent) &&
    (p.name === n || p.propertyName === n)
  );
};

/** `save` for `save` and for `handlers.save`. */
function calleeName(e: ts.Expression): string | null {
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) ? e.name.text : null;
}

/** `f` for `f(…)`, `console.log` for `console.log(…)`, else nothing. */
function calledAs({ expression: e }: ts.CallExpression): string {
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)
    ? `${e.expression.text}.${e.name.text}`
    : '';
}

/** `n` may be skipped while the code around it runs. */
const isBranch = (n: ts.Node, p: ts.Node) =>
  ((ts.isIfStatement(p) || ts.isIterationStatement(p, false)) &&
    ts.isStatement(n)) ||
  (ts.isConditionalExpression(p) && p.condition !== n) ||
  (ts.isBinaryExpression(p) &&
    p.right === n &&
    /^(?:&&|\|\||\?\?)$/.test(p.operatorToken.getText()));

/** The part of a function that runs with `n`: a block, a case, or one side of a
 * condition. A check there says nothing about the other parts. */
function partOf(n: ts.Node): ts.Node {
  let x = n;
  for (; x.parent; x = x.parent) {
    if (isBranch(x, x.parent)) break;
    if (ts.isBlock(x) || ts.isCaseOrDefaultClause(x) || ts.isFunctionLike(x))
      break;
  }
  return x;
}

/** A value that is only tested is not used. */
function isTested(e: ts.Node): boolean {
  const p = e.parent;
  return (
    ts.isIfStatement(p) ||
    ts.isPrefixUnaryExpression(p) ||
    ts.isTypeOfExpression(p) ||
    ts.isExpressionStatement(p) ||
    (ts.isConditionalExpression(p) && p.condition === e) ||
    (ts.isBinaryExpression(p) &&
      /^(?:[!=]==?|&&)$/.test(p.operatorToken.getText()) &&
      (p.left === e || p.operatorToken.getText() !== '&&'))
  );
}

const isLog = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && /^console\./.test(calledAs(n));
/** Only turns a value into text. */
const isText = (n: ts.CallExpression) =>
  /^(?:String|JSON\.stringify)$/.test(calledAs(n));

/** What one function does with the arguments it gets. */
export function readArguments({ fn, at, rest }: Handler): Reading {
  const names = new Map<string, Rest>();
  const checks: ts.Node[] = [];
  const reads: ts.Node[] = [];
  const lost: ts.Node[] = [];
  const passed: (Reading['passed'][number] & { node: ts.Node })[] = [];

  const bind = (name: ts.BindingName, left: Rest): void => {
    if (ts.isIdentifier(name)) names.set(name.text, left);
    else if (left.length === 0 || ts.isArrayBindingPattern(name))
      reads.push(name);
    else
      for (const e of name.elements) {
        if (e.dotDotDotToken) bind(e.name, left);
        else if ((e.propertyName ?? e.name).getText() === left[0])
          bind(e.name, left.slice(1));
      }
  };
  /** The way from `e` to the arguments, or null when they are not in it. */
  const restOf = (e: ts.Expression): Rest | null => {
    const x = unwrap(e);
    if (ts.isIdentifier(x)) return names.get(x.text) ?? null;
    if (isOr(x)) return restOf(x.left);
    if (!ts.isPropertyAccessExpression(x)) return null;
    const left = restOf(x.expression);
    return left && left[0] === x.name.text ? left.slice(1) : null;
  };
  const pass = (call: ts.CallExpression, i: number, left: Rest) => {
    const e = unwrap(call.expression);
    const isCheck =
      ts.isPropertyAccessExpression(e) &&
      SCHEMA_CHECKS.has(e.name.text) &&
      !isFormatParse(e);
    if (isCheck && i === 0 && left.length === 0) {
      if (stopsBadData(call)) checks.push(call);
    } else
      passed.push({
        callee: calleeName(e),
        to: e,
        at: i,
        rest: left,
        node: call,
      });
  };
  const use = (n: ts.Expression, left: Rest) => {
    let e: ts.Node = n;
    while (
      ts.isExpression(e.parent) &&
      (unwrap(e.parent) === unwrap(n) ||
        (isOr(e.parent) && e.parent.left === e))
    )
      e = e.parent;
    const p = e.parent;
    if (
      (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
      p.expression === e
    ) {
      if (left.length === 0) reads.push(n);
    } else if (!isTested(e)) lost.push(n);
  };
  /** What goes to the log is not used, but a call in it may do more. */
  const visitLogged = (n: ts.Node): void =>
    ts.isCallExpression(n) && !isText(n)
      ? visit(n)
      : ts.forEachChild(n, visitLogged);
  const visit = (n: ts.Node): void => {
    if (ts.isTypeNode(n)) return;
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const left = restOf(n.initializer);
      if (left) return bind(n.name, left);
    }
    if (isLog(n)) return n.arguments.forEach(visitLogged);
    if (ts.isCallExpression(n)) {
      visit(n.expression);
      n.arguments.forEach((a, i) => {
        const left = restOf(a);
        if (left) pass(n, i, left);
        else visit(a);
      });
      return;
    }
    if (ts.isExpression(n) && !isName(n)) {
      const left = restOf(n);
      if (left) return use(n, left);
    }
    ts.forEachChild(n, visit);
  };
  const parameter = fn.parameters[at];
  if (parameter) bind(parameter.name, rest);
  if (fn.body) visit(fn.body);

  /** Each part of the function with a check → where the first one ends. */
  const checkedFrom = new Map<ts.Node, number>();
  for (const c of checks) {
    const part = partOf(c);
    if (!checkedFrom.has(part)) checkedFrom.set(part, c.end);
  }
  /** Whether no check runs before the arguments are used at `at`. */
  const isOpen = (n: ts.Node, from = n.end): boolean => {
    for (let x = n; ; x = x.parent) {
      if ((checkedFrom.get(x) ?? Infinity) <= from) return false;
      if (x === fn) return true;
    }
  };
  return {
    checked: checks.length > 0,
    read: reads.some((n) => isOpen(n)),
    lost: lost.some((n) => isOpen(n)),
    passed: passed
      .filter((p) => isOpen(p.node))
      .map(({ node: _call, ...p }) => p),
  };
}

/** The name a function is written with. */
function nameOf(fn: ts.FunctionLikeDeclaration): string {
  const p = fn.parent;
  const isValue = ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p);
  return (isValue ? p.name : fn.name)?.getText() ?? 'handler';
}

const placeOf = (n: ts.Node) => {
  const sf = n.getSourceFile();
  return `${sf.fileName}:${lineOf(sf, n)}`;
};

/** A name on the way to a function, and the name that led to it. */
interface Step {
  key: unknown;
  by: Step | null;
}

/** A name that leads back to itself stands for something outside these files. */
function isStepOf(last: Step | null, key: unknown): boolean {
  let step = last;
  while (step && step.key !== key) step = step.by;
  return step !== null;
}

/** The functions the arguments of a tool call end in, each as `name file:line`,
 * and in the same form the calls whose function was not found (`lost`). Calls
 * are followed into every function they may run in the files the server
 * reaches. */
export function traceArguments({
  call,
  sources,
  graph,
}: {
  call: ts.CallExpression;
  sources: ReadonlyMap<string, ts.SourceFile>;
  graph: ReadonlyMap<string, readonly string[]>;
}): { checked: string[]; read: string[]; lost: string[] } {
  const reached = reachedFrom({ graph, from: [call.getSourceFile().fileName] });
  const calleesOf = calleesIn(
    [...reached].flatMap((file) => sources.get(file) ?? [])
  );
  const checked = new Set<string>();
  const read = new Set<string>();
  const lost = new Set<string>();
  const done = new Set<string>();
  /** The functions still to read. Lists, here and below, for a chain of calls
   * can be longer than the stack allows. */
  const handlers: Handler[] = [];

  const followCall = (p: Passed): void => {
    const seen = new Set<unknown>();
    const steps: { to: Callee; by: Step | null }[] = [{ to: p.to, by: null }];
    for (let step = steps.pop(); step; step = steps.pop()) {
      const { to, by } = step;
      const e = isFunction(to) ? to : unwrap(to);
      if (isFunction(e)) {
        handlers.push({ fn: e, at: p.at, rest: p.rest });
        continue;
      }
      const key = ts.isPropertyAccessExpression(e) ? e.name.text : e;
      const next = (seen.has(key) ? [] : calleesOf(e)).filter(
        (c) => !isFunction(c) || c.parameters[p.at]
      );
      if (seen.has(key) ? isStepOf(by, key) : next.length === 0)
        lost.add(`${p.callee ?? 'handler'} ${placeOf(p.to)}`);
      seen.add(key);
      for (const c of next) steps.push({ to: c, by: { key, by } });
    }
  };

  const own = handlerOf(call);
  const given = call.arguments[1];
  if (own) handlers.push(own);
  else if (given)
    followCall({ callee: calleeName(given), to: given, at: 0, rest: REQUEST });
  else lost.add(`handler ${placeOf(call)}`);
  // The list grows while it is read.
  for (const handler of handlers) {
    const { fn, at, rest } = handler;
    const key = [fn.getSourceFile().fileName, fn.pos, at, ...rest].join(' ');
    if (done.has(key)) continue;
    done.add(key);
    const r = readArguments(handler);
    const label = `${nameOf(fn)} ${placeOf(fn)}`;
    if (r.checked) checked.add(label);
    if (r.read) read.add(label);
    if (r.lost) lost.add(label);
    r.passed.forEach(followCall);
  }
  const sorted = (names: ReadonlySet<string>) => [...names].sort();
  return { checked: sorted(checked), read: sorted(read), lost: sorted(lost) };
}

/** `CL-TYPE` for an MCP server when every function that takes the arguments
 * checks them. Else a note: the functions that read them unchecked, or, when
 * there are none, those that were not found. */
export function mcpArguments({
  touchpoints,
  sources,
  graph,
}: {
  touchpoints: readonly Touchpoint[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  graph: ReadonlyMap<string, readonly string[]>;
}): { controls: Control[]; notes: Note[] } {
  const controls: Control[] = [];
  const notes: Note[] = [];
  for (const t of touchpoints) {
    const sf = sources.get(t.file);
    if (t.class !== 'mcp-tool-surface' || !sf) continue;
    const call = callAt(sf, t);
    if (!call) continue;
    const { checked, read, lost } = traceArguments({ call, sources, graph });
    const of = { touchpointId: t.id, rung: 'CL-TYPE' };
    if (read.length > 0) notes.push({ ...of, state: 'absent', evidence: read });
    else if (lost.length > 0 || checked.length === 0)
      notes.push(
        ...unknownNote({
          ...of,
          evidence: lost.length > 0 ? lost : [`${t.file}:${t.line}`],
        })
      );
    else
      controls.push({
        id: `CL-TYPE:${t.id}`,
        rung: 'CL-TYPE',
        file: t.file,
        evidence: `the arguments are checked in ${checked.join(', ')}`,
        attachedTo: [t.id],
      });
  }
  return { controls, notes };
}
