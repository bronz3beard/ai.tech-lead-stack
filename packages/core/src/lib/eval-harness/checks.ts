/**
 * Schema checks (`S.parse(x)` and the like): the code that runs only when a
 * check passed. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer, unwrap } from './ast';
import { declarationOf } from './classify-provider';
import { importOf, isPackage, specifierOf } from './trace-client';
import { isAssignment, readsAfter } from './variables';

/** The methods of a schema that check a value. */
export const SCHEMA_CHECKS = new Set([
  'parse',
  'safeParse',
  'parseAsync',
  'safeParseAsync',
]);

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

/** The last name of a function: `parse` for `S.parse`, and for `p` after
 * `import { parse as p }`. */
export function nameOf(f: ts.Expression): string {
  const e = unwrap(f);
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  if (!ts.isIdentifier(e)) return '';
  const name = importOf(e.getSourceFile(), e.text)?.name ?? 'default';
  return name === 'default' ? e.text : name;
}

const VALIBOT = 'valibot';
/** What a schema check gets: `S.parse(x)`, or `v.parse(S, x)` of valibot;
 * undefined for any other call. */
export function checkedBy(call: ts.CallExpression): ts.Expression | undefined {
  if (!SCHEMA_CHECKS.has(nameOf(call.expression))) return undefined;
  const e = unwrap(call.expression);
  const root = ts.isPropertyAccessExpression(e) ? unwrap(e.expression) : e;
  if (
    ts.isIdentifier(root) &&
    declarationOf(root) === undefined &&
    specifierOf(root) === VALIBOT
  )
    return call.arguments[1];
  return ts.isPropertyAccessExpression(e) && !isFormatParse(e)
    ? call.arguments[0]
    : undefined;
}

/** Functions of the language that give what they got in another form. */
export const KEEPS =
  /^(?:String|Number|Boolean|structuredClone|(?:JSON|Object|Array|Promise|Buffer)\.\w+)$/;
/** `f` for `f(…)` and `a.f` for `a.f(…)`, when both are of the language. */
export function globalName(call: ts.CallExpression): string {
  const e = unwrap(call.expression);
  const root = ts.isPropertyAccessExpression(e) ? e.expression : e;
  const isGlobal =
    ts.isIdentifier(root) &&
    declarationOf(root) === undefined &&
    !specifierOf(root);
  return isGlobal ? e.getText() : '';
}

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

/** `console.log(…)`, `logger.info(…)`, `this.log.warn(…)`. */
export function isLog(n: ts.Node): n is ts.CallExpression {
  if (!ts.isCallExpression(n)) return false;
  const e = n.expression;
  if (!ts.isPropertyAccessExpression(e)) return false;
  const { expression: of, name } = e;
  const last = ts.isPropertyAccessExpression(of) ? of.name : of;
  if (!ts.isIdentifier(last)) return false;
  return (
    last.text === 'console' ||
    (/^log(?:ger)?$/i.test(last.text) &&
      /^(?:trace|debug|info|log|warn|error|fatal)$/.test(name.text))
  );
}

/** Only turns a value into text. */
export const isText = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && /^(?:String|JSON\.stringify)$/.test(calledAs(n));

/** `new Error(…)`: what goes in is shown, not used. */
export const isError = (n: ts.Node): n is ts.NewExpression =>
  ts.isNewExpression(n) && n.expression.getText().endsWith('Error');

/** A value that is only tested is not used. */
export function isTested(e: ts.Node): boolean {
  const p = e.parent;
  return (
    ts.isIfStatement(p) ||
    ts.isPrefixUnaryExpression(p) ||
    ts.isTypeOfExpression(p) ||
    ts.isExpressionStatement(p) ||
    (ts.isCallExpression(p) && calledAs(p) === 'Array.isArray') ||
    (ts.isConditionalExpression(p) && p.condition === e) ||
    (ts.isBinaryExpression(p) &&
      /^(?:[!=]==?|&&)$/.test(p.operatorToken.getText()) &&
      (p.left === e || p.operatorToken.getText() !== '&&'))
  );
}

/** `n` may be skipped while the code around it runs. */
const isBranch = (n: ts.Node, p: ts.Node) =>
  ((ts.isIfStatement(p) || ts.isIterationStatement(p, false)) &&
    ts.isStatement(n)) ||
  (ts.isConditionalExpression(p) && p.condition !== n) ||
  (ts.isBinaryExpression(p) &&
    p.right === n &&
    /^(?:&&|\|\||\?\?)$/.test(p.operatorToken.getText()));

/** What is asked before `n` runs: the `a` of `if (a) n`, `a ? n : …`, `a && n`. */
export function askedBefore(n: ts.Node): ts.Node[] {
  const out: ts.Node[] = [];
  for (let x = n; x.parent && !ts.isFunctionLike(x); x = x.parent) {
    const first = isBranch(x, x.parent) && ts.forEachChild(x.parent, (c) => c);
    if (first && first !== x) out.push(first);
  }
  return out;
}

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
export function leaves(s: ts.Statement | undefined): boolean {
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

/** Whether a `catch` may leave: it does so sometimes, or it calls something
 * that is no log. */
const mayLeave = oncePer((block: ts.Block): boolean => {
  const todo: ts.Node[] = [block];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (ts.isStatement(n) && n !== block && !ts.isBlock(n) && leaves(n))
      return true;
    if (ts.isCallExpression(n) && !isLog(n)) return true;
    if (!ts.isFunctionLike(n)) ts.forEachChild(n, (c) => void todo.push(c));
  }
  return false;
});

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
  // valibot
  ['output', GOOD],
  ['issues', BAD],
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
export function outerOf(n: ts.Node): ts.Node {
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
  /** The value is in a variable, or taken apart into some. */
  const hold = (e: ts.Node, v: Value): void => {
    const reads = readsAfter(e, { mayStartEmpty: false });
    const { name: to } = e.parent as { name?: ts.Node };
    const parts =
      to && ts.isObjectBindingPattern(to)
        ? new Map(to.elements.map((x) => [x.name.getText(), x]))
        : null;
    if (!reads) {
      isUsed = true;
      // The variable gets other values too: code after them may ask it.
      const { left } = e.parent as Partial<ts.BinaryExpression>;
      const kept = left && ts.isIdentifier(left) && declarationOf(left);
      let at = e;
      while (kept && at.parent.pos >= kept.end) at = at.parent;
      after(at, false);
    }
    for (const [name, all] of reads ?? []) {
      const part = parts?.get(name);
      const says = parts
        ? v.says === 'answer' &&
          !v.isLater &&
          PARTS.get((part?.propertyName ?? part?.name)?.getText() ?? '')
        : v.says;
      if (!says) isUsed = true;
      else for (const of of all) add({ ...v, says, of, isHeld: true });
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

  const method = nameOf(check.expression);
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
    else if (ts.isVariableDeclaration(p) || isAssignment(p)) hold(e, v);
    else if (ts.isPropertyAccessExpression(p)) {
      const name = p.name.text;
      const part = says === 'answer' && !isLater && PARTS.get(name);
      if (part) todo.push({ ...v, of: p, says: part });
      else if (isLater && ts.isCallExpression(p.parent))
        chain(p.parent, name, v);
      else isUsed = true;
    } else {
      isUsed = true;
      // `list.filter((x) => S.safeParse(x).success)`: the list may be checked.
      const isGiven = ts.isReturnStatement(p) || ts.isArrowFunction(p);
      const f = isGiven && enclosingFunction(e);
      if (f && ts.isCallExpression(outerOf(f).parent))
        after(outerOf(f).parent, false);
      if (isLater) after(e, false);
      else if (typeof says !== 'string') test(v, e, says);
    }
  }
  return isUsed ? out : null;
});

/** What is known about the code at `use`: a check passed before it, that may be
 * so, or no check guards it. */
export type Cover = 'checked' | 'maybe' | 'open';

/** Each part of the code → where what `regions` guard in it begins.
 * `catchLeaves`: whether a `catch` goes away, so that what comes after its
 * `try` ran only when the check passed. */
function startsOf(
  regions: readonly Region[],
  catchLeaves: (block: ts.Block) => boolean
) {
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
        (!p.catchClause || catchLeaves(p.catchClause.block));
      at = goesOn ? p : null;
    }
  }
  return out;
}

export function coverOf(regions: readonly Region[]) {
  const sure = startsOf(
    regions.filter((r) => r.isSure),
    leaves
  );
  const maybe = startsOf(regions, mayLeave);
  /** The first starts in the parts around a node. */
  const known = new Map<ts.Node, { sure: number; maybe: number }>();
  return (use: ts.Node): Cover => {
    const path: ts.Node[] = [];
    let x = use;
    for (; x && !known.has(x); x = x.parent) path.push(x);
    let first = known.get(x) ?? { sure: Infinity, maybe: Infinity };
    for (let y = path.pop(); y; y = path.pop()) {
      const [a = Infinity, b = Infinity] = [sure.get(y), maybe.get(y)];
      if (a < first.sure || b < first.maybe)
        first = {
          sure: Math.min(a, first.sure),
          maybe: Math.min(b, first.maybe),
        };
      known.set(y, first);
    }
    if (first.sure <= use.end) return 'checked';
    return first.maybe <= use.end ? 'maybe' : 'open';
  };
}
