/**
 * Whether a listed function of the project (`truncate(doc, 4000)`) surely cuts
 * what it gets, or refuses what is too long. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { functionBehind, returnsOf } from './callees';
import { nameOf } from './checks';
import { namesIn } from './classify-provider';
import { asksHere, boundBy, isCut } from './hand-cuts';
import { isNothing, valueOf } from './options';
import type { Sources } from './trace-client';
import { isName, writtenAt } from './variables';

/** They leave a text as short as it is. */
export const KEEPS_SHORT = /^(?:trim(?:Start|End)?|toString|join)$/;

const nodesIn = oncePer((root: ts.Node): ts.Node[] => {
  const out: ts.Node[] = [root];
  // The list grows while it is read.
  for (const n of out) ts.forEachChild(n, (c) => void out.push(c));
  return out;
});

/** Whether every parameter that a size is made of has a value: a default, or an
 * argument of the call. */
function isGiven(
  size: ts.Node,
  fn: ts.FunctionLikeDeclaration,
  call: ts.CallExpression
): boolean {
  return nodesIn(size).every((n) => {
    if (!ts.isIdentifier(n) || isName(n)) return true;
    const at = writtenAt(n);
    const index = fn.parameters.findIndex((p) => p.name === at);
    const param = fn.parameters[index];
    if (!param || namesIn(param.name).length !== 1) return !param;
    if (param.initializer) return true;
    const given = call.arguments[index];
    if (!given || isNothing(unwrap(given))) return false;
    // `options.max` may hold nothing, and then nothing is cut.
    const x = valueOf(given);
    return !param.questionToken || !ts.isPropertyAccessExpression(x);
  });
}

/** Whether a listed function surely limits what `call` gives it. One that no
 * file here shows is taken at its name. */
export function isSureCut(call: ts.CallExpression, sources: Sources): boolean {
  const fn = functionBehind(call.expression, sources);
  if (!fn?.body) return true;
  const isShort = (e: ts.Expression): boolean => {
    const x = valueOf(e);
    if (ts.isTemplateExpression(x))
      return x.templateSpans.every((s) => isShort(s.expression));
    if (ts.isBinaryExpression(x)) return isShort(x.left) && isShort(x.right);
    if (ts.isConditionalExpression(x)) {
      const all = [x.whenTrue, x.whenFalse].map(isShort);
      return asksHere(x.condition) && isGiven(x.condition, fn, call)
        ? all.includes(true)
        : !all.includes(false);
    }
    if (!ts.isCallExpression(x)) return ts.isStringLiteralLike(x);
    if (isCut(x)) return x.arguments.length > 0 && isGiven(lastOf(x), fn, call);
    const f = unwrap(x.expression);
    return (
      ts.isPropertyAccessExpression(f) &&
      KEEPS_SHORT.test(nameOf(f)) &&
      isShort(f.expression)
    );
  };
  /** It throws, or gives nothing or a short text. */
  const endsShort = (then: ts.Statement): boolean => {
    const last = ts.isBlock(then) ? then.statements.at(-1)! : then;
    const e = ts.isReturnStatement(last) ? last.expression : undefined;
    return !e || isNothing(unwrap(e)) || isShort(e);
  };
  // `if (text.length > max) throw …`, on the way to every answer.
  const isRefused = nodesIn(fn.body).some((n) => {
    const by =
      ts.isPropertyAccessExpression(n) && /^(?:length|size)$/.test(n.name.text)
        ? boundBy(n)
        : null;
    return (
      !!by &&
      by !== 'unclear' &&
      isOnWay(by, fn) &&
      endsShort(by.thenStatement) &&
      isGiven(by.expression, fn, call)
    );
  });
  const all = returnsOf(fn);
  return (
    isRefused ||
    (all.some(isShort) &&
      all.every((e) => isShort(e) || isShortBy(e, (c) => isGiven(c, fn, call))))
  );
}

const lastOf = (call: ts.CallExpression) =>
  call.arguments[call.arguments.length - 1];

/** `if (text.length <= max) return text;` */
function isShortBy(
  e: ts.Expression,
  isGivenIn: (condition: ts.Expression) => boolean
): boolean {
  let s: ts.Node = e;
  while (!ts.isStatement(s)) s = s.parent;
  const by = ts.isBlock(s.parent) ? s.parent.parent : s.parent;
  return (
    ts.isIfStatement(by) && asksHere(by.expression) && isGivenIn(by.expression)
  );
}

/** Whether every run of `fn` comes to `by`: only loops stand around it. */
function isOnWay(by: ts.Node, fn: ts.FunctionLikeDeclaration): boolean {
  for (let n = by.parent; n !== fn.body; n = n.parent)
    if (!n || !(ts.isBlock(n) || ts.isIterationStatement(n, false)))
      return false;
  return true;
}
