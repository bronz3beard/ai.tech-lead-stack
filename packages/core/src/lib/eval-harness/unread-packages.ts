/** AI packages a parsed file uses whose calls no rule reads. */
import ts from 'typescript';

import { UNREAD_PACKAGES } from '../stack/ai-rules';
import { type ImportRef, importsOf, oncePer, requiresOf } from './ast';
import { packageNamed } from './package-scripts';

/** A class loads what it extends; every other `extends` and `implements` is
 * for types. */
const isBaseClass = ({ parent }: ts.Node) =>
  ts.isHeritageClause(parent) &&
  parent.token === ts.SyntaxKind.ExtendsKeyword &&
  ts.isClassLike(parent.parent);

/** The names a file uses, and only as types: TypeScript leaves their import
 * out, so nothing of the package runs. */
const typeNames = oncePer((sf: ts.SourceFile) => {
  const types = new Set<string>();
  const values = new Set<string>();
  const visit = (node: ts.Node, inType: boolean): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) (inType ? types : values).add(node.text);
    if (ts.isExpressionWithTypeArguments(node) && isBaseClass(node)) {
      visit(node.expression, false);
      node.typeArguments?.forEach((t) => visit(t, true));
      return;
    }
    const isType =
      inType || ts.isTypeNode(node) || ts.isInterfaceDeclaration(node);
    ts.forEachChild(node, (child) => visit(child, isType));
  };
  visit(sf, false);
  return new Set([...types].filter((name) => !values.has(name)));
});

const isForTypes = (sf: ts.SourceFile, ref: ImportRef) => {
  const names = [
    ref.defaultName,
    ref.namespace,
    ...ref.named.map((n) => n.local),
  ].filter((name) => name !== null);
  return (
    ref.typeOnly ||
    (names.length > 0 && names.every((name) => typeNames(sf).has(name)))
  );
};

/** What a file imports or requires as it runs, as it is written there. */
export const loadedBy = (sf: ts.SourceFile): string[] => [
  ...importsOf(sf)
    .filter((ref) => !isForTypes(sf, ref))
    .map((ref) => ref.specifier),
  ...requiresOf(sf),
];

const isUnread = (name: string) =>
  UNREAD_PACKAGES.some((entry) =>
    entry.endsWith('/') ? name.startsWith(entry) : name === entry
  );

/** The packages of `UNREAD_PACKAGES` that a file loads. */
export const unreadPackages = (sf: ts.SourceFile): string[] =>
  [...new Set(loadedBy(sf).map(packageNamed).filter(isUnread))].sort();
