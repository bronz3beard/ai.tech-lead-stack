/**
 * A text whose length ends the function when it is too long, before the call
 * that sends it: `if (doc.length > 8000) throw …`. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { isText, nameOf, outerOf } from './checks';
import { boundBy } from './hand-cuts';
import { findOption } from './options';
import { builtBy, typeOf } from './schemas';
import type { Sources } from './trace-client';
import { historyOf, writtenAt } from './variables';

/** So many characters limit nothing. */
const MOST = 10_000_000;

/** A number that is written in the code, also as `8 * 1024` or in a `const`. */
function numberIn(e: ts.Expression, sources: Sources, steps = 8): number {
  const x = steps > 0 ? builtBy({ e, sources }) : undefined;
  if (!x) return NaN;
  if (ts.isNumericLiteral(x)) return Number(x.text);
  // `LIMITS.chars` of another file
  if (ts.isPropertyAccessExpression(x)) {
    const of = builtBy({ e: x.expression, sources });
    const { value, seen } = findOption(of, x.name.text);
    return value && seen ? numberIn(value, sources, steps - 1) : NaN;
  }
  if (!ts.isBinaryExpression(x)) return NaN;
  const [a, b] = [x.left, x.right].map((n) => numberIn(n, sources, steps - 1));
  switch (x.operatorToken.kind) {
    case ts.SyntaxKind.AsteriskToken:
      return a * b;
    case ts.SyntaxKind.PlusToken:
      return a + b;
    case ts.SyntaxKind.MinusToken:
      return a - b;
    default:
      return NaN;
  }
}

/** The `if` that ends the function when `size` is more than a number that is
 * written in the code. */
function endOver(size: ts.Node, sources: Sources): ts.IfStatement[] {
  const e = outerOf(size);
  const p = e.parent;
  if (!ts.isBinaryExpression(p) || !/^[<>]=?$/.test(p.operatorToken.getText()))
    return [];
  const by = boundBy(size);
  const max = numberIn(p.left === e ? p.right : p.left, sources);
  return by && by !== 'unclear' && max < MOST ? [by] : [];
}

/** By the places that read a variable. */
const guardsOf = oncePer((sources: Sources) =>
  oncePer((read: readonly ts.Identifier[]) =>
    read.flatMap((id) => {
      const size = outerOf(id).parent;
      return ts.isPropertyAccessExpression(size) && size.name.text === 'length'
        ? endOver(size, sources)
        : [];
    })
  )
);

/** `string`, `string | undefined`, `Promise<string>`. */
function isTextType(type: ts.TypeNode): boolean {
  if (ts.isUnionTypeNode(type))
    return type.types.every(
      (t) => /^(?:undefined|null)$/.test(t.getText()) || isTextType(t)
    );
  const [of] =
    ts.isTypeReferenceNode(type) && type.typeName.getText() === 'Promise'
      ? (type.typeArguments ?? [])
      : [];
  return type.kind === ts.SyntaxKind.StringKeyword || (!!of && isTextType(of));
}

/** They give a text, whatever they belong to. */
const GIVES_TEXT =
  /^(?:trim(?:Start|End)?|to(?:String|(?:Lower|Upper)Case)|join|text|replace(?:All)?|readFile(?:Sync)?)$/;
/** Whether `e` surely is a text: the length of a list counts its parts. */
function isTextValue(e: ts.Expression, sources: Sources, steps = 8): boolean {
  const x = unwrap(e);
  const next = (n: ts.Expression) => isTextValue(n, sources, steps - 1);
  if (steps === 0) return false;
  if (ts.isStringLiteralLike(x) || ts.isTemplateExpression(x)) return true;
  if (ts.isConditionalExpression(x))
    return next(x.whenTrue) && next(x.whenFalse);
  if (ts.isBinaryExpression(x))
    return x.operatorToken.kind === ts.SyntaxKind.PlusToken
      ? next(x.left) || next(x.right)
      : /^(?:\?\?|\|\|)$/.test(x.operatorToken.getText()) &&
          next(x.left) &&
          next(x.right);
  if (ts.isIdentifier(x)) return isTextName(x, sources, steps - 1);
  if (!ts.isCallExpression(x)) return false;
  const type = functionBehind(x.expression, sources)?.type;
  return type
    ? isTextType(type)
    : GIVES_TEXT.test(nameOf(x.expression)) || isText(x);
}
function isTextName(id: ts.Identifier, sources: Sources, steps = 8): boolean {
  const type = typeOf(id);
  if (type) return isTextType(type);
  const at = writtenAt(id);
  const { values } = historyOf(id);
  return (
    !!at &&
    ts.isIdentifier(at) &&
    values.length > 0 &&
    values.every((v) => isTextValue(v, sources, steps))
  );
}

/** `typeof doc !== 'string' || doc.length > 8000`: only a text goes on. */
function asksForText(e: ts.Expression, name: string): boolean {
  const x = unwrap(e);
  if (!ts.isBinaryExpression(x)) return false;
  const { left, right, operatorToken: by } = x;
  if (by.kind === ts.SyntaxKind.BarBarToken)
    return asksForText(left, name) || asksForText(right, name);
  return (
    /^!==?$/.test(by.getText()) &&
    ts.isTypeOfExpression(left) &&
    left.expression.getText() === name &&
    ts.isStringLiteralLike(right) &&
    right.text === 'string'
  );
}

/** Whether nothing sets a variable again after `by`, or in a function that may
 * run after it. */
const isSetBefore = (id: ts.Identifier, by: ts.IfStatement) =>
  historyOf(id).values.every(
    (v) =>
      v.end <= by.pos &&
      (ts.isVariableDeclaration(v.parent) ||
        enclosingFunction(v) === enclosingFunction(by))
  );

/** Whether `by` always runs before `sent`: a function with a name of its own may
 * be called earlier. */
function isOnWay(by: ts.IfStatement, sent: ts.Node): boolean {
  if (by.end > sent.pos) return false;
  for (let n = sent; n && !ts.isFunctionDeclaration(n); n = n.parent)
    if (n === by.parent) return true;
  return false;
}

/** The `if` that lets only a short text come to the call `sent`, for a variable
 * that is sent as it is. */
export function guardOf({
  id,
  sent,
  sources,
}: {
  id: ts.Identifier;
  sent: ts.CallExpression;
  sources: Sources;
}): ts.IfStatement | undefined {
  return guardsOf(sources)(historyOf(id).read).find(
    (by) =>
      isOnWay(by, sent) &&
      isSetBefore(id, by) &&
      (asksForText(by.expression, id.text) || isTextName(id, sources))
  );
}
