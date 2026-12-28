/**
 * Which functions a call may run: found by name, never guessed for a name that
 * stands for a value built at run time. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { callsOf, oncePer, unwrap } from './ast';
import { bindingOf, declaredAs } from './classify-provider';
import { valueOf } from './options';
import { importedAs, importOf, type Sources } from './trace-client';
import { isAssignment } from './variables';

/** A function, or the expression that stands for one. */
export type Callee = ts.FunctionLikeDeclaration | ts.Expression;

export const isFunction = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
  ts.isFunctionLike(n) && 'body' in n && n.body !== undefined;

/** What a function gives back, without the functions in it. */
export const returnsOf = oncePer((fn: ts.FunctionLikeDeclaration) => {
  if (!fn.body || !ts.isBlock(fn.body))
    return fn.body ? [fn.body as ts.Expression] : [];
  const out: ts.Expression[] = [];
  const todo: ts.Node[] = [fn.body];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
    ts.forEachChild(n, (c) => {
      if (!ts.isFunctionLike(c)) todo.push(c);
    });
  }
  return out;
});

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
      isAssignment(n) &&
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
export function valuesOf(e: ts.Expression): Callee[] {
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

/** The function of this repository that `e` names: one of this file, an
 * imported one, or a method of the class around it. */
export function functionBehind(
  e: ts.Expression,
  sources: Sources,
  steps = 5
): ts.FunctionLikeDeclaration | undefined {
  const x = unwrap(e);
  if (isFunction(x)) return x;
  if (steps === 0) return undefined;
  if (ts.isPropertyAccessExpression(x)) {
    let owner: ts.Node | undefined = x;
    if (x.expression.kind !== ts.SyntaxKind.ThisKeyword) return undefined;
    while (owner && !ts.isClassLike(owner)) owner = owner.parent;
    const own = owner?.members.find((m) => m.name?.getText() === x.name.text);
    return own && isFunction(own) ? own : undefined;
  }
  if (!ts.isIdentifier(x)) return undefined;
  const d = declaredAs(x) ?? importedAs({ id: x, sources });
  if (d && isFunction(d)) return d;
  const value = declaredAs(x) === undefined ? d : bindingOf(x);
  return value && ts.isExpression(value)
    ? functionBehind(value, sources, steps - 1)
    : undefined;
}
