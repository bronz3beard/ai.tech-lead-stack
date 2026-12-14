/**
 * Syntax-only reading of JS/TS sources for eval-harness: no type checker, no
 * program, no file access (the caller passes the text).
 */
import ts from 'typescript';

export interface ImportRef {
  specifier: string;
  named: { imported: string; local: string }[];
  namespace: string | null;
}

export interface CallRef {
  node: ts.CallExpression;
  /** `f` for `f(…)`, `g` for `obj.g(…)`. */
  callee: string;
  /** `obj` for `obj.g(…)` when `obj` is an identifier, else null. */
  receiver: string | null;
  line: number;
  /** Property names of the first argument when it is an object literal. */
  keys: string[];
}

export function parseSource({ path, text }: { path: string; text: string }) {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
}

export const lineOf = (sf: ts.SourceFile, node: ts.Node) =>
  sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

/** Static imports, `export … from`, and `import('<literal>')`, in source order. */
export function importsOf(sf: ts.SourceFile): ImportRef[] {
  const out: ImportRef[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const ref: ImportRef = {
        specifier: node.moduleSpecifier.text,
        named: [],
        namespace: null,
      };
      const bindings = ts.isImportDeclaration(node)
        ? node.importClause?.namedBindings
        : undefined;
      if (bindings && ts.isNamespaceImport(bindings))
        ref.namespace = bindings.name.text;
      if (bindings && ts.isNamedImports(bindings))
        ref.named = bindings.elements.map((e) => ({
          imported: (e.propertyName ?? e.name).text,
          local: e.name.text,
        }));
      out.push(ref);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      out.push({
        specifier: node.arguments[0].text,
        named: [],
        namespace: null,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

export function objectKeys(node: ts.Node | undefined): string[] {
  if (!node || !ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((p) =>
    p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
      ? [p.name.text]
      : []
  );
}

/** Calls whose callee is a name or `name.member`, in source order. */
export function callsOf(sf: ts.SourceFile): CallRef[] {
  const out: CallRef[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const e = node.expression;
      const named = ts.isIdentifier(e)
        ? { callee: e.text, receiver: null }
        : ts.isPropertyAccessExpression(e)
          ? {
              callee: e.name.text,
              receiver: ts.isIdentifier(e.expression)
                ? e.expression.text
                : null,
            }
          : null;
      if (named)
        out.push({
          node,
          ...named,
          line: lineOf(sf, node),
          keys: objectKeys(node.arguments[0]),
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
