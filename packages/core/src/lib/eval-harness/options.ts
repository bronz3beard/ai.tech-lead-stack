/**
 * Options of an SDK call or client, read from its object argument: written at
 * the call or held in one `const`. Anything else is not seen. Pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { bindingOf } from './classify-provider';

/** What an expression stands for, following `const` names. */
export function valueOf(e: ts.Expression, steps = 3): ts.Expression {
  const x = unwrap(e);
  const init = ts.isIdentifier(x) && steps > 0 ? bindingOf(x) : null;
  return init ? valueOf(init, steps - 1) : x;
}

/** Names whose object is changed after it is made: `p.x = …`, `delete p.x`,
 * `Object.assign(p, …)`. By name, so a shadowing one counts too. */
const changedNames = oncePer((sf: ts.SourceFile) => {
  const out = new Set<string>();
  const add = (e: ts.Expression): void => {
    const x = unwrap(e);
    if (ts.isIdentifier(x)) out.add(x.text);
    else if (
      ts.isPropertyAccessExpression(x) ||
      ts.isElementAccessExpression(x)
    )
      add(x.expression);
  };
  const visit = (n: ts.Node): void => {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      n.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      !ts.isIdentifier(n.left)
    )
      add(n.left);
    if (ts.isDeleteExpression(n)) add(n.expression);
    if (
      ts.isCallExpression(n) &&
      n.arguments[0] &&
      n.expression.getText(sf) === 'Object.assign'
    )
      add(n.arguments[0]);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
});
/** Whether the object that a name stands for is changed after it is made. */
export function isChanged(e: ts.Expression, steps = 3): boolean {
  const x = unwrap(e);
  if (!ts.isIdentifier(x) || steps === 0) return false;
  const init = bindingOf(x);
  return (
    changedNames(x.getSourceFile()).has(x.text) ||
    (!!init && isChanged(init, steps - 1))
  );
}

interface Found {
  value?: ts.Expression;
  /** False when something that cannot be read may set it. */
  seen: boolean;
}

/** How many spread objects one lookup reads. */
const MAX_SPREADS = 50;

/** One property of an object literal (or a `const` with one). The last of the
 * same name wins, also one from a spread. `done` holds the objects this lookup
 * has read: a second look at one finds nothing new. */
function propertyOf(
  { value: e, seen }: Found,
  name: string,
  done = new Set<ts.Expression>()
): Found {
  if (!e) return { seen };
  const obj = valueOf(e);
  if (!ts.isObjectLiteralExpression(obj) || done.size > MAX_SPREADS)
    return { seen: false };
  if (done.has(obj)) return { seen: seen && !isChanged(e) };
  done.add(obj);
  let all = seen && !isChanged(e);
  for (const p of [...obj.properties].reverse()) {
    if (ts.isSpreadAssignment(p)) {
      const found = propertyOf({ value: p.expression, seen: true }, name, done);
      if (found.value) return { value: found.value, seen: all && found.seen };
      all &&= found.seen;
    } else if (p.name && ts.isComputedPropertyName(p.name)) all = false;
    else if (ts.isShorthandPropertyAssignment(p) && p.name.text === name)
      return { value: p.name, seen: all };
    else if (
      p.name &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === name
    )
      // A method or an accessor of that name holds no value to read.
      return ts.isPropertyAssignment(p)
        ? { value: p.initializer, seen: all }
        : { seen: false };
  }
  return { seen: all };
}

/** `null` or `undefined`. */
export const isNothing = (e: ts.Expression) =>
  e.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isIdentifier(e) && e.text === 'undefined');

/** The option at a dotted path (`text.format`); `null` and `undefined` count
 * as not given. */
export function findOption(e: ts.Expression | undefined, path: string): Found {
  const { value, seen } = path
    .split('.')
    .reduce<Found>((found, name) => propertyOf(found, name), {
      value: e,
      seen: true,
    });
  return value && !isNothing(unwrap(value)) ? { value, seen } : { seen };
}
export const optionAt = (e: ts.Expression | undefined, path: string) =>
  findOption(e, path).value;
