/**
 * Schema checks (`S.parse(x)` and the like): the code that runs only when a
 * check passed. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer } from './ast';
import { declarationOf } from './classify-provider';

/** The methods of a schema that check a value. */
export const SCHEMA_CHECKS = new Set([
  'parse',
  'safeParse',
  'parseAsync',
  'safeParseAsync',
]);

/** The code in `node`, or all that runs after it. It runs only when the check
 * passed, or, when that is not sure, after an answer that something uses. */
export interface Region {
  node: ts.Node;
  isAfter: boolean;
  isSure: boolean;
}

/** `f` for `f(…)`, `console.log` for `console.log(…)`, else nothing. */
export function calledAs({ expression: e }: ts.CallExpression): string {
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)
    ? `${e.expression.text}.${e.name.text}`
    : '';
}

export const isLog = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && /^console\./.test(calledAs(n));

/** `a.name`, `{ name: … }`, `{ name: x } = …`: a name, not a use of a value. */
export const isName = (n: ts.Node) => {
  const p = n.parent as { name?: ts.Node; propertyName?: ts.Node };
  return (
    !ts.isShorthandPropertyAssignment(n.parent) &&
    (p.name === n || p.propertyName === n)
  );
};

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

/** Whether the code after `s` never runs once `s` did. */
function leaves(s: ts.Statement | undefined): boolean {
  if (!s) return false;
  if (ts.isBlock(s)) return leaves(s.statements.at(-1));
  if (ts.isIfStatement(s))
    return leaves(s.thenStatement) && leaves(s.elseStatement);
  if (ts.isExpressionStatement(s))
    return (
      ts.isCallExpression(s.expression) &&
      calledAs(s.expression) === 'process.exit'
    );
  return (
    ts.isReturnStatement(s) ||
    ts.isThrowStatement(s) ||
    ts.isBreakOrContinueStatement(s)
  );
}

/** `=`, `+=`, `??=` and the like. */
export const isAssignment = (n: ts.Node): n is ts.BinaryExpression =>
  ts.isBinaryExpression(n) &&
  n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
  n.operatorToken.kind <= ts.SyntaxKind.LastAssignment;

interface Uses {
  read: ts.Identifier[];
  set: ts.Identifier[];
}

const isScope = (n: ts.Node) =>
  ts.isFunctionLike(n) ||
  ts.isBlock(n) ||
  ts.isModuleBlock(n) ||
  ts.isCatchClause(n) ||
  ts.isIterationStatement(n, false);

/** Where each variable of a file is read, and where it is set again. */
const usesIn = oncePer((sf: ts.SourceFile) => {
  const out = new Map<ts.VariableDeclaration, Map<string, Uses>>();
  /** `names`: the uses of each name in the scope around `n`. */
  const visit = (n: ts.Node, names: Map<string, Uses>): void => {
    if (ts.isIdentifier(n) && !isName(n)) {
      let uses = names.get(n.text);
      if (!uses) {
        const d = declarationOf(n);
        const known = (d && out.get(d)) ?? new Map<string, Uses>();
        uses = known.get(n.text) ?? { read: [], set: [] };
        if (d) out.set(d, known.set(n.text, uses));
        names.set(n.text, uses);
      }
      const isSet = isAssignment(n.parent) && n.parent.left === n;
      uses[isSet ? 'set' : 'read'].push(n);
    }
    const inner = isScope(n) ? new Map<string, Uses>() : names;
    ts.forEachChild(n, (c) => visit(c, inner));
  };
  visit(sf, new Map());
  return out;
});

/** The reads of a variable that has one value, or null when it gets more. */
function readsOf(d: ts.VariableDeclaration, name: string) {
  const uses = usesIn(d.getSourceFile()).get(d)?.get(name);
  const values = (d.initializer ? 1 : 0) + (uses?.set.length ?? 0);
  return values === 1 ? (uses?.read ?? []) : null;
}

/** Whether a check passed when a value is true, and when it is false. */
interface Truth {
  whenTrue: boolean;
  whenFalse: boolean;
}
/** What a value says about a check: `throws`, there is none when the check
 * failed; `answer`, it has a `success`; `unsure`, no more is known. */
type Says = 'throws' | 'answer' | 'unsure' | Truth;

const GOOD: Truth = { whenTrue: true, whenFalse: false };
const BAD: Truth = { whenTrue: false, whenFalse: true };
const NOTHING: Truth = { whenTrue: false, whenFalse: false };
const PARTS = new Map([
  ['success', GOOD],
  ['data', GOOD],
  ['error', BAD],
]);
const not = ({ whenTrue, whenFalse }: Truth): Truth => ({
  whenTrue: whenFalse,
  whenFalse: whenTrue,
});

/** What `a === false` says when `a` says `truth`. */
function compared(p: ts.BinaryExpression, truth: Truth): Truth {
  const op = p.operatorToken.getText();
  const values = [p.left, p.right].map((e) => e.getText());
  if (!/^[!=]==?$/.test(op)) return NOTHING;
  const isTrue = values.includes('true');
  if (!isTrue && !values.some((v) => /^(?:false|null|undefined)$/.test(v)))
    return NOTHING;
  return isTrue === op.startsWith('=') ? truth : not(truth);
}

/** A value that comes from a check, and how it got here. */
interface Value {
  of: ts.Node;
  says: Says;
  /** A promise of it. */
  isLater: boolean;
  /** Read from a variable. */
  isHeld?: boolean;
}

/** The value without parentheses, `as …` and `!` around it. */
function outerOf(n: ts.Node): ts.Node {
  let e = n;
  while (
    ts.isParenthesizedExpression(e.parent) ||
    ts.isAsExpression(e.parent) ||
    ts.isSatisfiesExpression(e.parent) ||
    ts.isNonNullExpression(e.parent)
  )
    e = e.parent;
  return e;
}

/** `(e) => { throw … }`: the failure goes on. */
const throwsAgain = (f: ts.ArrowFunction | ts.FunctionExpression) =>
  ts.isBlock(f.body) &&
  f.body.statements.at(-1)?.kind === ts.SyntaxKind.ThrowStatement &&
  !/\breturn\b/.test(f.body.getText());

/** The code that a check guards, or null when nothing uses its answer:
 * `S.safeParse(x);` alone changes nothing. */
export const regionsOf = oncePer((check: ts.CallExpression) => {
  const out: Region[] = [];
  let isUsed = false;
  const todo: Value[] = [];
  const done = new Set<ts.Node>();

  const cover = (node: ts.Node) =>
    out.push({ node, isAfter: false, isSure: true });
  const after = (node: ts.Node, isSure: boolean) =>
    out.push({ node, isAfter: true, isSure });
  const add = (v: Value): void => {
    const isSure = v.says === 'throws';
    const isNew = v.of === check || ts.isAwaitExpression(v.of);
    if (!v.isLater && isNew) after(v.of, isSure);
    if (!v.isLater && (isSure || v.says === 'unsure')) isUsed = true;
    else todo.push(v);
  };
  const hold = (d: ts.VariableDeclaration, name: string, v: Value): void => {
    const reads = readsOf(d, name);
    if (!reads) isUsed = true;
    else for (const of of reads) add({ ...v, of, isHeld: true });
  };
  const take = (d: ts.VariableDeclaration, v: Value): void => {
    if (ts.isIdentifier(d.name)) return hold(d, d.name.text, v);
    for (const e of d.name.elements) {
      const says =
        v.says === 'answer' && !v.isLater && ts.isBindingElement(e)
          ? PARTS.get((e.propertyName ?? e.name).getText())
          : undefined;
      if (says && ts.isBindingElement(e) && ts.isIdentifier(e.name))
        hold(d, e.name.text, { ...v, says });
      else isUsed = true;
    }
  };
  /** `p.then(f)`, `p.catch(f)` and `p.finally(f)`: a promise again. */
  const chain = (call: ts.CallExpression, method: string, v: Value): void => {
    const [f, other] = call.arguments;
    const written =
      f && (ts.isArrowFunction(f) || ts.isFunctionExpression(f)) ? f : null;
    let { says } = v;
    if (method === 'then') {
      isUsed = true;
      if (written && says === 'throws') cover(written.body);
      if (other || says !== 'throws') says = 'unsure';
    } else if (method === 'catch' && says === 'throws') {
      if (!written) says = 'unsure';
      else if (!throwsAgain(written)) says = GOOD;
    }
    add({ ...v, of: call, says });
  };
  const test = (v: Value, e: ts.Node, truth: Truth): void => {
    const p = e.parent;
    const next = (says: Truth) => {
      if (says.whenTrue || says.whenFalse) todo.push({ ...v, of: p, says });
    };
    const { whenTrue, whenFalse } = truth;
    if (ts.isPrefixUnaryExpression(p)) {
      if (p.operator === ts.SyntaxKind.ExclamationToken) next(not(truth));
    } else if (ts.isConditionalExpression(p) && p.condition === e) {
      if (whenTrue) cover(p.whenTrue);
      if (whenFalse) cover(p.whenFalse);
    } else if (ts.isIfStatement(p)) {
      const { thenStatement: yes, elseStatement: no } = p;
      if (whenTrue) cover(yes);
      if (whenFalse && no) cover(no);
      if ((whenFalse && leaves(yes)) || (whenTrue && leaves(no)))
        after(p, true);
    } else if (ts.isBinaryExpression(p)) {
      const op = p.operatorToken.kind;
      const isAnd = op === ts.SyntaxKind.AmpersandAmpersandToken;
      if (!isAnd && op !== ts.SyntaxKind.BarBarToken)
        return next(compared(p, truth));
      if (p.left === e && (isAnd ? whenTrue : whenFalse)) cover(p.right);
      next(
        isAnd ? { whenTrue, whenFalse: false } : { whenTrue: false, whenFalse }
      );
    }
  };

  const method = ts.isPropertyAccessExpression(check.expression)
    ? check.expression.name.text
    : '';
  add({
    of: check,
    says: method.startsWith('safe') ? 'answer' : 'throws',
    isLater: method.endsWith('Async'),
  });
  for (let v = todo.pop(); v; v = todo.pop()) {
    const e = outerOf(v.of);
    if (done.has(e)) continue;
    done.add(e);
    const p = e.parent;
    const { says, isLater } = v;
    const isDropped =
      ts.isExpressionStatement(p) ||
      ts.isVoidExpression(p) ||
      (!v.isHeld && isLog(p));
    if (isDropped) continue;
    if (ts.isAwaitExpression(p)) add({ ...v, of: p, isLater: false });
    else if (ts.isVariableDeclaration(p)) take(p, v);
    else if (isAssignment(p) && p.right === e && ts.isIdentifier(p.left)) {
      const d = declarationOf(p.left);
      if (d) hold(d, p.left.text, v);
      else isUsed = true;
    } else if (ts.isPropertyAccessExpression(p)) {
      const name = p.name.text;
      const part = says === 'answer' && !isLater && PARTS.get(name);
      if (part) todo.push({ ...v, of: p, says: part });
      else if (isLater && ts.isCallExpression(p.parent))
        chain(p.parent, name, v);
      else isUsed = true;
    } else {
      isUsed = true;
      if (isLater) after(e, false);
      else if (typeof says !== 'string') test(v, e, says);
    }
  }
  return isUsed ? out : null;
});

/** What is known about the code at `use`: a check passed before it, that may be
 * so, or no check guards it. */
export type Cover = 'checked' | 'maybe' | 'open';

/** Each part of the code → where what `regions` guard in it begins. */
function startsOf(regions: readonly Region[]) {
  const out = new Map<ts.Node, number>();
  for (const { node, isAfter } of regions) {
    if (!isAfter) out.set(node, node.pos);
    for (let at = isAfter ? node : null; at;) {
      const part = partOf(at);
      if ((out.get(part) ?? Infinity) <= at.end) break;
      out.set(part, at.end);
      // After a `try` too, unless its `catch` goes on: that hides a failure.
      const p: ts.Node | undefined = part.parent;
      const goesOn =
        p &&
        ts.isTryStatement(p) &&
        p.tryBlock === part &&
        (!p.catchClause || leaves(p.catchClause.block));
      at = goesOn ? p : null;
    }
  }
  /** The first start in the parts around a node. */
  const known = new Map<ts.Node, number>();
  return (n: ts.Node): number => {
    const path: ts.Node[] = [];
    let x = n;
    for (; x && !known.has(x); x = x.parent) path.push(x);
    let first = known.get(x) ?? Infinity;
    for (const y of path.reverse()) {
      first = Math.min(first, out.get(y) ?? Infinity);
      known.set(y, first);
    }
    return first;
  };
}

export function coverOf(regions: readonly Region[]) {
  const sure = startsOf(regions.filter((r) => r.isSure));
  const maybe = startsOf(regions.filter((r) => !r.isSure));
  return (use: ts.Node): Cover => {
    if (sure(use) <= use.end) return 'checked';
    return maybe(use) <= use.end ? 'maybe' : 'open';
  };
}
