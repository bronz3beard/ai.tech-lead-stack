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

type Field = ts.PropertyDeclaration | ts.ParameterDeclaration;
/** Where a class says that it has a field: in a line of its own, or as
 * `constructor(private name: string)`. */
const fieldsOf = oncePer((owner: ts.ClassLikeDeclaration) => {
  const out = new Map<string, Field>();
  for (const m of owner.members)
    if (ts.isPropertyDeclaration(m)) out.set(m.name.getText(), m);
    else if (ts.isConstructorDeclaration(m))
      for (const p of m.parameters)
        if (p.modifiers?.length) out.set(p.name.getText(), p);
  return out;
});

/** Where the class around `this.name` says that it has it. */
export function fieldOf(e: ts.PropertyAccessExpression): Field | undefined {
  const owner = classAround(e);
  return owner && fieldsOf(owner).get(e.name.text);
}

/** Every value that `this.name` may have, also the default of
 * `constructor(private name = 'x')`. */
export function fieldValuesOf(e: ts.PropertyAccessExpression): ts.Expression[] {
  const owner = classAround(e);
  const values = (owner && fieldValues(owner).get(e.name.text)) ?? [];
  const field = fieldOf(e);
  // The start of a field with a line of its own is among the values.
  return field && ts.isParameter(field) && field.initializer
    ? [...values, field.initializer]
    : values;
}
