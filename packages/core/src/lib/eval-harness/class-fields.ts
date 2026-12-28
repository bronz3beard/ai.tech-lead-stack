/**
 * What a field of a class holds, when it gets one value only. TypeScript AST
 * only, pure.
 */
import ts from 'typescript';

import { oncePer } from './ast';

/** The values each `this.<name>` gets in a class. */
const fieldValues = oncePer((owner: ts.ClassLikeDeclaration) => {
  const out = new Map<string, ts.Expression[]>();
  const add = (name: string, value: ts.Expression) => {
    const values = out.get(name);
    if (values) values.push(value);
    else out.set(name, [value]);
  };
  const visit = (n: ts.Node): void => {
    if (n !== owner && ts.isClassLike(n)) return;
    if (ts.isPropertyDeclaration(n)) {
      if (n.initializer) add(n.name.getText(), n.initializer);
    } else if (
      ts.isBinaryExpression(n) &&
      ts.isPropertyAccessExpression(n.left) &&
      n.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
      n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    )
      add(n.left.name.text, n.right);
    ts.forEachChild(n, visit);
  };
  visit(owner);
  return out;
});

/** The class that `this` stands for in `e`. */
function classAround(e: ts.Node): ts.ClassLikeDeclaration | undefined {
  let owner: ts.Node | undefined = e.parent;
  while (owner && !ts.isClassLike(owner)) owner = owner.parent;
  return owner;
}

/** The one value `this.name` gets in its class, else null. */
export function fieldValue(
  e: ts.PropertyAccessExpression
): ts.Expression | null {
  const owner = classAround(e);
  const values = owner && fieldValues(owner).get(e.name.text);
  return values?.length === 1 ? values[0] : null;
}

/** Every value that `this.name` may have, also the default of
 * `constructor(private name = 'x')`. */
export function fieldValuesOf(e: ts.PropertyAccessExpression): ts.Expression[] {
  const owner = classAround(e);
  if (!owner) return [];
  const made = owner.members
    .filter(ts.isConstructorDeclaration)
    .flatMap((m) => m.parameters)
    .filter((p) => p.modifiers?.length && p.name.getText() === e.name.text);
  return [
    ...(fieldValues(owner).get(e.name.text) ?? []),
    ...made.flatMap((p) => p.initializer ?? []),
  ];
}
