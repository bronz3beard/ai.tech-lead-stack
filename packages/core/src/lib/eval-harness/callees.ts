/**
 * Which functions a call may run: found by name, never guessed for a name that
 * stands for a value built at run time. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { callsOf, oncePer } from './ast';
import { bindingOf, declaredAs } from './classify-provider';
import { valueOf } from './options';
import { importOf } from './trace-client';

/** A function, or the expression that stands for one. */
export type Callee = ts.FunctionLikeDeclaration | ts.Expression;

export const isFunction = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
  ts.isFunctionLike(n) && 'body' in n && n.body !== undefined;

/** Not a text, a number or an object, which are never called. */
const mayBeCalled = (n: ts.Node) =>
  isFunction(n) ||
  ts.isIdentifier(n) ||
  ts.isCallExpression(n) ||
  ts.isPropertyAccessExpression(n) ||
  ts.isElementAccessExpression(n);

/** `save` for a function or a constant of a file, `.save` for a method or a
 * property. */
function calleesByName(files: readonly ts.SourceFile[]) {
  const out = new Map<string, Callee[]>();
  const add = (name: string, callee: Callee | undefined) => {
    if (!callee || !mayBeCalled(callee)) return;
    const known = out.get(name);
    if (known) known.push(callee);
    else out.set(name, [callee]);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name) add(n.name.text, n);
    else if (ts.isMethodDeclaration(n)) add(`.${n.name.getText()}`, n);
    else if (ts.isShorthandPropertyAssignment(n))
      add(`.${n.name.text}`, n.name);
    else if (ts.isPropertyAssignment(n) || ts.isPropertyDeclaration(n))
      add(`.${n.name.getText()}`, n.initializer);
    else if (ts.isVariableStatement(n) && ts.isSourceFile(n.parent))
      for (const d of n.declarationList.declarations)
        add(d.name.getText(), d.initializer);
    ts.forEachChild(n, visit);
  };
  files.forEach(visit);
  return out;
}

/** The maps of a file that get a value after they were written out. */
const changedMaps = oncePer((sf: ts.SourceFile) => {
  const out = new Set<ts.Expression>();
  const visit = (n: ts.Node): void => {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      (ts.isPropertyAccessExpression(n.left) ||
        ts.isElementAccessExpression(n.left))
    )
      out.add(valueOf(n.left.expression));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  for (const { callee, node } of callsOf(sf))
    if (callee === 'assign' && node.arguments[0])
      out.add(valueOf(node.arguments[0]));
  return out;
});

/** Every value of a map written out in the file of its use; none when one of
 * them cannot be seen. */
function valuesOf(e: ts.Expression): Callee[] {
  const map = valueOf(e);
  if (!ts.isObjectLiteralExpression(map)) return [];
  if (changedMaps(map.getSourceFile()).has(map)) return [];
  const values = map.properties.flatMap((p): Callee[] => {
    if (ts.isShorthandPropertyAssignment(p)) return [p.name];
    if (ts.isPropertyAssignment(p)) return [p.initializer];
    return ts.isMethodDeclaration(p) ? [p] : [];
  });
  return values.length === map.properties.length ? values : [];
}

/** One step from an expression to what it stands for, in these files; none
 * when that is not known. */
export function calleesIn(files: readonly ts.SourceFile[]) {
  const byName = calleesByName(files);
  const named = (name: string) => byName.get(name) ?? [];
  return (e: ts.Expression): Callee[] => {
    if (ts.isElementAccessExpression(e)) return valuesOf(e.expression);
    if (ts.isPropertyAccessExpression(e))
      return [...named(`.${e.name.text}`), ...named(e.name.text)];
    if (!ts.isIdentifier(e)) return [];
    const declared = declaredAs(e);
    if (declared && ts.isFunctionDeclaration(declared)) return [declared];
    if (declared !== undefined) return [bindingOf(e) ?? []].flat();
    const from = importOf(e.getSourceFile(), e.text);
    const isElsewhere = from && !from.ref.specifier.startsWith('.');
    return isElsewhere ? [] : named(from?.name ?? e.text);
  };
}
