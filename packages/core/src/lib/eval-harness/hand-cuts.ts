/**
 * What may keep an input small without a listed name: `doc.slice(0, MAX)`, a
 * condition on a length, a function that may hold one. It proves no limit, but
 * no gap either. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { namesIn } from './classify-provider';
import { globalName, isLog, KEEPS, leaves, nameOf, outerOf } from './checks';
import { isOfNode } from './import-graph';
import { GUARD, OF_LANGUAGE, PASSES_ON } from './may-check';
import { valueOf } from './options';
import { type Sources, specifierOf } from './trace-client';
import { historyOf, isAssignment, isName } from './variables';

const CUTS = /^(?:slice|substring|substr|splice|toSpliced)$/;
/** Methods that give all of what they belong to, or data as it is read. */
const PLAIN =
  /^(?:trim(?:Start|End)?|to(?:String|(?:Lower|Upper)Case|JSON|Fixed|\w*String|Sorted|Reversed|Array)|join|split|map|flatMap|flat|filter|find(?:Last)?(?:Index)?|concat|replace(?:All)?|normalize|pad(?:Start|End)|repeat|reverse|sort|fill|at|pop|shift|push|unshift|keys|values|entries|get(?:All)?|has|set|add|append|delete|reduce(?:Right)?|forEach|some|every|includes|startsWith|endsWith|(?:lastI|i)ndexOf|charAt|test|match(?:All)?|exec|then|catch|finally|text|json|formData|arrayBuffer|blob|readFile(?:Sync)?)$/;
const PLAIN_CLASS =
  /^(?:Date|Map|Set|URL|URLSearchParams|RegExp|Text(?:De|En)coder|Uint8Array|Array|\w*Error|Promise|Headers|Response|Request|FormData|Blob|File)$/;
/** What a comparison names when it asks how long something is. */
const SIZE =
  /length|size|bytes|tokens?|chars|budget|limit|count|total|used|context|max/i;
const TURNS = /steps?\b|turns?\b|iterations?|rounds?\b|attempts?|tries|retr/i;

const isMinus = (e: ts.Expression) =>
  ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken;
/** `now.toISOString()`, also through a `const`. */
function isDate(e: ts.Expression): boolean {
  const x = valueOf(e);
  return (
    ts.isCallExpression(x) &&
    /^to(?!String)\w+String$/.test(nameOf(x.expression))
  );
}

const isLength = (e: ts.Node): boolean =>
  ts.isPropertyAccessExpression(e) &&
  /^(?:length|size|byteLength)$/.test(e.name.text);
/** `/^.{0,500}/` */
const isShortMatch = (e: ts.Node) =>
  ts.isRegularExpressionLiteral(e) && /\{\d*,?\d+\}/.test(e.text);

/** `s.slice(0, MAX)`, `list.slice(-10)`; `s.slice(1)`, `s.slice(head.length)` and
 * `s.slice(0, -1)` only take a little off. */
export function isCut(call: ts.CallExpression): boolean {
  const f = unwrap(call.expression);
  if (globalName(call) === 'Math.min') return true;
  if (call.arguments.some(isShortMatch)) return true;
  if (!ts.isPropertyAccessExpression(f) || !CUTS.test(f.name.text))
    return false;
  if (f.name.text.endsWith('splice') || f.name.text === 'toSpliced')
    return call.arguments.length > 0;
  const [from, to] = call.arguments;
  if (!from || (to && isMinus(to)) || isDate(f.expression)) return false;
  return !!to || !(ts.isNumericLiteral(from) || isLength(from));
}

/** It only logs, or remembers that it did (`state.warned = true`). */
function isIdle(s: ts.Statement): boolean {
  if (ts.isBlock(s)) return s.statements.every(isIdle);
  if (ts.isIfStatement(s))
    return (
      isIdle(s.thenStatement) && (!s.elseStatement || isIdle(s.elseStatement))
    );
  if (!ts.isExpressionStatement(s)) return false;
  const e = unwrap(s.expression);
  return (
    isLog(e) ||
    (isAssignment(e) &&
      ts.isPropertyAccessExpression(e.left) &&
      e.right.kind === ts.SyntaxKind.TrueKeyword)
  );
}

const isRelation = (n: ts.Node): n is ts.BinaryExpression =>
  ts.isBinaryExpression(n) && /^[<>]=?$/.test(n.operatorToken.getText());
/** `> 0` asks whether there is any. */
const isAny = (n: ts.BinaryExpression) =>
  [n.left, n.right].some((e) => ts.isNumericLiteral(e) && Number(e.text) < 2);
/** `total + c.length > MAX_CHARS`; not `i < docs.length` of a `for`, and not a
 * number of turns. */
function asksSize(n: ts.Node): boolean {
  if (!isRelation(n) || isAny(n)) return false;
  if (ts.isForStatement(n.parent) && isLength(n.right)) return false;
  if (ts.isIfStatement(n.parent) && isIdle(n.parent)) return false;
  const text = [n.left, n.right]
    .flatMap((e) => [e, valueOf(e)])
    .map((e) => e.getText().slice(0, 200))
    .join(' ');
  return SIZE.test(text) && !TURNS.test(text);
}

/** A call that is no cut and gives all of what it gets, or data as it is
 * read. */
function isKnown(call: ts.CallExpression): boolean {
  const f = unwrap(call.expression);
  const ofLanguage = globalName(call);
  if (KEEPS.test(ofLanguage) || OF_LANGUAGE.test(ofLanguage) || isLog(call))
    return true;
  let root = f;
  while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
  const from = ts.isIdentifier(root) ? specifierOf(root) : undefined;
  if (from !== undefined && isOfNode(from)) return true;
  if (ts.isPropertyAccessExpression(f))
    return (
      f.expression.kind !== ts.SyntaxKind.ThisKeyword &&
      (PLAIN.test(f.name.text) || CUTS.test(f.name.text))
    );
  return from === 'ai' && /^convertTo(?:Core|Model)Messages$/.test(nameOf(f));
}

interface Facts {
  /** Something in it is cut. */
  cuts: boolean;
  /** Something in it asks for a size. */
  asks: boolean;
  /** What it calls, when it is not known what that gives. */
  calls: ts.CallExpression[];
}
const factsOf = oncePer((root: ts.Node): Facts => {
  const out: Facts = { cuts: false, asks: false, calls: [] };
  /** `isEach`: a callback that gets one part after the other; what it cuts does
   * not limit how many there are. */
  const todo = [{ n: root, isEach: false }];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const { n, isEach } = next;
    if (isLog(n)) continue;
    out.asks ||= asksSize(n);
    if (!isEach && ts.isCallExpression(n)) {
      if (isCut(n)) out.cuts = true;
      else if (!isKnown(n) && !isSent(n)) out.calls.push(n);
    }
    if (!isEach && ts.isNewExpression(n) && n.arguments?.length)
      out.cuts ||= !PLAIN_CLASS.test(n.expression.getText());
    if (!isEach && ts.isTaggedTemplateExpression(n)) out.cuts = true;
    const callee = ts.isCallExpression(n) && n.expression;
    const isMap = callee && nameOf(callee) === 'map';
    ts.forEachChild(
      n,
      (c) =>
        void todo.push({
          n: c,
          isEach: isEach || (isMap && ts.isFunctionLike(c)),
        })
    );
  }
  return out;
});
/** `await db.save(doc);`: what it gives is not used. */
const isSent = (call: ts.CallExpression) => {
  let e = outerOf(call).parent;
  if (ts.isAwaitExpression(e)) e = e.parent;
  return ts.isExpressionStatement(e) && PASSES_ON.test(nameOf(call.expression));
};

/** Whether code cuts something or asks for a size, itself. */
export const cutsHere = (n: ts.Node) => factsOf(n).cuts || factsOf(n).asks;
/** Whether it asks for a size, itself. */
export const asksHere = (n: ts.Node) => factsOf(n).asks;

/** How many functions behind one call are read. */
const MAX_FUNCTIONS = 50;
const known = oncePer((_: Sources) => new Map<ts.Node, boolean>());

/** Whether code, or a function that it calls, may cut something. */
export function mayCut(root: ts.Node, sources: Sources): boolean {
  const found = known(sources).get(root);
  if (found !== undefined) return found;
  const seen = new Set([root]);
  const isUnclear = (n: ts.Node) =>
    cutsHere(n) ||
    seen.size > MAX_FUNCTIONS ||
    factsOf(n).calls.some((call) => {
      const own = functionBehind(call.expression, sources);
      if (own) seen.add(own);
      return !own;
    });
  // The set grows while it is read.
  let may = false;
  for (const n of seen) if ((may = isUnclear(n))) break;
  known(sources).set(root, may);
  return may;
}

/** Whether what a call gives may be a part of what it got. */
export function callMayCut(call: ts.CallExpression, sources: Sources): boolean {
  if (isCut(call)) return true;
  const own = functionBehind(call.expression, sources);
  return own ? mayCut(own, sources) : !isKnown(call);
}

/** The statement that asks for what a call gives, or that is only the call. */
function askedIn(call: ts.Node, steps = 3): ts.Statement | null {
  let e = outerOf(call);
  if (ts.isAwaitExpression(e.parent)) e = outerOf(e.parent);
  if (ts.isExpressionStatement(e.parent)) return e.parent;
  while (
    ts.isPrefixUnaryExpression(e.parent) ||
    (ts.isBinaryExpression(e.parent) && !isAssignment(e.parent)) ||
    (ts.isPropertyAccessExpression(e.parent) && e.parent.expression === e)
  )
    e = outerOf(e.parent);
  const p = e.parent;
  if (ts.isVariableDeclaration(p) && steps > 0) {
    const names = ts.isIdentifier(p.name)
      ? [p.name]
      : p.name.elements.flatMap((x) =>
          ts.isBindingElement(x) && ts.isIdentifier(x.name) ? [x.name] : []
        );
    const reads = names.flatMap((name) => historyOf(name).read);
    for (const read of reads) {
      const by = askedIn(read, steps - 1);
      if (by) return by;
    }
    return null;
  }
  // `invariant(isShort(doc), 'too long')`
  if (ts.isCallExpression(p) && GUARD.test(nameOf(p.expression)))
    return askedIn(p, 0);
  const isAsked =
    ts.isExpressionStatement(p) ||
    ((ts.isIfStatement(p) || ts.isWhileStatement(p)) && p.expression === e);
  return isAsked ? p : null;
}

const has = (n: ts.Node, is: (n: ts.Node) => boolean): boolean =>
  is(n) || (ts.forEachChild(n, (c) => has(c, is)) ?? false);

/** By call: many model calls may send one value. */
const refusals = oncePer(
  (_: Sources) => new Map<ts.CallExpression, ts.Statement | null>()
);
/** The statement that may stop the code, or keep the value back, by what `call`
 * says: `if (!isShort(doc)) return`, `assertShort(doc)`. */
function refusalBy(
  call: ts.CallExpression,
  sources: Sources
): ts.Statement | null {
  const all = refusals(sources);
  const found = all.get(call);
  if (found !== undefined) return found;
  const by = callMayCut(call, sources) ? askedIn(call) : null;
  const names = new Set(
    call.arguments.map(rootOf).filter((name) => name !== undefined)
  );
  // `if (isGerman(doc)) system = 'Sei kurz.'` says nothing of the value.
  const isAbout = (n: ts.Node) =>
    ts.isReturnStatement(n) ||
    ts.isThrowStatement(n) ||
    ts.isBreakOrContinueStatement(n) ||
    (ts.isCallExpression(n) && !isLog(n)) ||
    (ts.isIdentifier(n) && names.has(n.text));
  const { statement, thenStatement, elseStatement } = (by ?? {}) as Partial<
    ts.IfStatement & ts.WhileStatement
  >;
  const refuses =
    !!by &&
    (ts.isExpressionStatement(by)
      ? !isSent(call)
      : !isIdle(by) &&
        [statement, thenStatement, elseStatement].some(
          (s) => s && has(s, isAbout)
        ));
  all.set(call, refuses ? by : null);
  return refuses ? by : null;
}

/** Whether a value may not come to the model call `sent` because of what `call`,
 * which gets it, says. */
export function mayRefuse({
  call,
  isSize,
  sent,
  sources,
}: {
  call: ts.CallExpression;
  /** It gets the length only. */
  isSize: boolean;
  sent: ts.CallExpression;
  sources: Sources;
}): boolean {
  const by = call === sent ? null : refusalBy(call, sources);
  if (!by || (isSize && ts.isExpressionStatement(by))) return false;
  return by.getSourceFile() !== sent.getSourceFile() || by.pos < sent.pos;
}

/** Whether a function chooses the value or something else: `isShort(doc) ? doc :
 * ''`. */
export function mayChoose(
  e: ts.ConditionalExpression,
  sources: Sources
): boolean {
  const named = (n: ts.Node, name: string) =>
    has(n, (x) => ts.isIdentifier(x) && x.text === name);
  return has(
    e.condition,
    (n) =>
      ts.isCallExpression(n) &&
      callMayCut(n, sources) &&
      n.arguments.some((a) => {
        const name = rootOf(a);
        return !!name && (named(e.whenTrue, name) || named(e.whenFalse, name));
      })
  );
}

/** The variable that `a`, `a.b` and `a[0].b` begin with. */
function rootOf(e: ts.Node): string | undefined {
  let x = e;
  while (
    ts.isPropertyAccessExpression(x) ||
    ts.isElementAccessExpression(x) ||
    ts.isNonNullExpression(x)
  )
    x = x.expression;
  return ts.isIdentifier(x) ? x.text : undefined;
}

/** For each parameter of a function, whether it may be in what the function
 * gives: not the name of a model that it only compares. */
export const givesBack = oncePer((fn: ts.FunctionLikeDeclaration) => {
  /** What each variable gets, also by `lines.push(…)` and `o.text = …`. */
  const values = new Map<string, ts.Node[]>();
  const link = (name: string | undefined, all: readonly ts.Node[]) => {
    if (!name) return;
    const known = values.get(name);
    if (known) known.push(...all);
    else values.set(name, [...all]);
  };
  const given: ts.Node[] = ts.isBlock(fn.body!) ? [] : [fn.body!];
  const todo: ts.Node[] = [fn.body!];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (isLog(n)) continue;
    if (ts.isReturnStatement(n)) given.push(n);
    else if (ts.isVariableDeclaration(n) && n.initializer)
      for (const name of namesIn(n.name)) link(name, [n.initializer]);
    else if (isAssignment(n)) link(rootOf(n.left), [n.right]);
    else if (ts.isCallExpression(n)) {
      const { expression: f, arguments: all } = n;
      if (ts.isPropertyAccessExpression(f)) link(rootOf(f), all);
      if (all.length > 1) link(rootOf(all[0]), all.slice(1));
    }
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  const names = new Set<string>();
  for (let n = given.pop(); n; n = given.pop()) {
    if (ts.isConditionalExpression(n)) {
      given.push(n.whenTrue, n.whenFalse);
      continue;
    }
    if (ts.isIdentifier(n) && !isName(n) && !names.has(n.text)) {
      names.add(n.text);
      given.push(...(values.get(n.text) ?? []));
    }
    ts.forEachChild(n, (c) => void given.push(c));
  }
  return fn.parameters.map((p) => namesIn(p.name).some((x) => names.has(x)));
});

/** Whether `new X(…)` gives data as it is. */
export const isPlainNew = (e: ts.NewExpression) =>
  PLAIN_CLASS.test(e.expression.getText());

/** `new Set(ids).size < ids.length` asks whether one is there twice. */
const asksDoubles = ({ left, right }: ts.BinaryExpression) =>
  [left, right].some(
    (e) =>
      ts.isPropertyAccessExpression(e) &&
      e.name.text === 'size' &&
      ts.isNewExpression(e.expression) &&
      e.expression.expression.getText() === 'Set'
  );

/** What a condition does about a size that is too big: leaves the function, by
 * that `if`, or something that is not known to help. */
export type Bound = ts.IfStatement | 'unclear';

const callsMore = (n: ts.Node): boolean =>
  (ts.isCallExpression(n) && !isLog(n)) ||
  (ts.forEachChild(n, callsMore) ?? false);

/** What the code does with a size; null when nothing depends on it, or when only
 * a small one is refused. */
export function boundBy(size: ts.Node, steps = 3): Bound | null {
  let e = outerOf(size);
  const isPartOfSum = (p: ts.Node) =>
    (ts.isBinaryExpression(p) &&
      /^(?:[-+*/]|\?\?)$/.test(p.operatorToken.getText())) ||
    (ts.isCallExpression(p) && globalName(p).startsWith('Math.'));
  while (isPartOfSum(e.parent)) e = outerOf(e.parent);
  let p = e.parent;
  if (ts.isAwaitExpression(p)) {
    e = outerOf(p);
    p = e.parent;
  }
  if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) && steps > 0) {
    const all = historyOf(p.name).read.map((r) => boundBy(r, steps - 1));
    return all.find((b) => b && b !== 'unclear') ?? all.find(Boolean) ?? null;
  }
  if (ts.isCallExpression(p) && p.expression !== e)
    return GUARD.test(nameOf(p.expression)) ? 'unclear' : null;
  if (!isRelation(p) || isAny(p) || asksDoubles(p)) return null;
  let isOver = (p.left === e) === p.operatorToken.getText().startsWith('>');
  let isWhole = true;
  let all = outerOf(p);
  for (; ; all = outerOf(all.parent)) {
    const by = all.parent;
    if (ts.isPrefixUnaryExpression(by)) isOver = !isOver;
    else if (ts.isBinaryExpression(by))
      isWhole &&= by.operatorToken.kind === ts.SyntaxKind.BarBarToken;
    else break;
  }
  const by = all.parent;
  if (isLog(by)) return null;
  if (!ts.isIfStatement(by) || by.expression !== all) return 'unclear';
  if (isIdle(by)) return null;
  const { thenStatement: then, elseStatement: other } = by;
  if (isOver) {
    const last = ts.isBlock(then) ? then.statements.at(-1) : then;
    const isEnd =
      last && (ts.isThrowStatement(last) || ts.isReturnStatement(last));
    return isEnd && isWhole ? by : 'unclear';
  }
  return !other && leaves(then) && !callsMore(then) ? null : 'unclear';
}
