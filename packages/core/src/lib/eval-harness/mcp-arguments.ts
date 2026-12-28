/**
 * What an MCP server does with the arguments of a tool call: checked with a
 * schema, read as they came, or passed on. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { lineOf, unwrap } from './ast';
import type { Control } from './detect-controls';
import { callAt } from './detect-direct-calls';
import { isFormatParse } from './detect-safeguards';
import type { Touchpoint } from './inventory-schema';

/** The properties that lead from a value to the arguments; none left: the
 * value is the arguments. */
type Rest = readonly string[];

/** A function, and which of its parameters holds the arguments. */
export interface Handler {
  fn: ts.FunctionLikeDeclaration;
  at: number;
  rest: Rest;
}

export interface Reading {
  /** The whole value goes to `.parse` or `.safeParse` of a schema. */
  checked: boolean;
  /** A property is read where no such check was made. */
  read: boolean;
  /** Used in a way that is not followed (put in an object, returned). */
  lost: boolean;
  passed: { callee: string | null; at: number; rest: Rest }[];
}

/** The callback of `setRequestHandler(CallToolRequestSchema, …)`. */
export function handlerOf(call: ts.CallExpression): Handler | null {
  const fn = call.arguments[1];
  return fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
    ? { fn, at: 0, rest: ['params', 'arguments'] }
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

/** The part of a function that runs with `n`: a block, a case, or one side of a
 * condition. A check there says nothing about the other parts. */
function partOf(n: ts.Node): ts.Node {
  let x = n;
  for (; x.parent; x = x.parent) {
    const p = x.parent;
    if (ts.isBlock(x) || ts.isCaseOrDefaultClause(x) || ts.isFunctionLike(x))
      break;
    if (ts.isConditionalExpression(p) && p.condition !== x) break;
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
      ['parse', 'safeParse'].includes(e.name.text) &&
      !isFormatParse(e);
    if (isCheck && i === 0 && left.length === 0) checks.push(call);
    else
      passed.push({
        callee: ts.isIdentifier(e)
          ? e.text
          : ts.isPropertyAccessExpression(e)
            ? e.name.text
            : null,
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
  const visit = (n: ts.Node): void => {
    if (ts.isTypeNode(n)) return;
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const left = restOf(n.initializer);
      if (left) return bind(n.name, left);
    }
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

  const parts = checks.map(partOf);
  const isOpen = (n: ts.Node) =>
    !parts.some((p) => p.pos <= n.pos && n.end <= p.end);
  return {
    checked: checks.length > 0,
    read: reads.some(isOpen),
    lost: lost.some(isOpen),
    passed: passed
      .filter((p) => isOpen(p.node))
      .map(({ callee, at: i, rest: left }) => ({ callee, at: i, rest: left })),
  };
}

/** `CL-TYPE` for an MCP server whose callback checks the arguments itself. */
export function mcpTypeControls({
  touchpoints,
  sources,
}: {
  touchpoints: readonly Touchpoint[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Control[] {
  return touchpoints.flatMap((t): Control[] => {
    const sf = sources.get(t.file);
    if (t.class !== 'mcp-tool-surface' || !sf) return [];
    const call = callAt(sf, t);
    const handler = call && handlerOf(call);
    if (!handler) return [];
    const r = readArguments(handler);
    if (!r.checked || r.read || r.lost || r.passed.length > 0) return [];
    return [
      {
        id: `CL-TYPE:${t.id}`,
        rung: 'CL-TYPE',
        file: t.file,
        evidence: `the arguments are checked at line ${lineOf(sf, handler.fn)}`,
        attachedTo: [t.id],
      },
    ];
  });
}
