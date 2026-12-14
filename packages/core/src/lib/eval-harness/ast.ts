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

export function parseSource({ path, text }: { path: string; text: string }) {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
}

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
