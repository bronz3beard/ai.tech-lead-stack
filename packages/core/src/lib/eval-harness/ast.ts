/**
 * Syntax-only reading of JS/TS sources for eval-harness: no type checker, no
 * program, no file access (the caller passes the text).
 */
import { posix } from 'node:path';

import ts from 'typescript';

export interface ImportRef {
  specifier: string;
  named: { imported: string; local: string }[];
  namespace: string | null;
  /** `X` of `import X from …`. */
  defaultName: string | null;
  /** Only types come from it (`import type …`, `import { type A }`). */
  typeOnly: boolean;
}

const importRef = (specifier: string): ImportRef => ({
  specifier,
  named: [],
  namespace: null,
  defaultName: null,
  typeOnly: false,
});

/** Computes a value once per syntax node (a file, a scope). */
export function oncePer<N extends object, V>(compute: (node: N) => V) {
  const done = new WeakMap<N, V>();
  return (node: N): V => {
    if (!done.has(node)) done.set(node, compute(node));
    return done.get(node)!;
  };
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
export const importsOf = oncePer((sf: ts.SourceFile) => {
  const out: ImportRef[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const ref = importRef(node.moduleSpecifier.text);
      const clause = ts.isImportDeclaration(node)
        ? node.importClause
        : undefined;
      const bindings = clause?.namedBindings;
      ref.defaultName = clause?.name?.text ?? null;
      ref.typeOnly = ts.isExportDeclaration(node)
        ? node.isTypeOnly
        : (clause?.isTypeOnly ?? false);
      if (bindings && ts.isNamespaceImport(bindings))
        ref.namespace = bindings.name.text;
      if (bindings && ts.isNamedImports(bindings)) {
        const { elements } = bindings;
        ref.named = elements.map((e) => ({
          imported: (e.propertyName ?? e.name).text,
          local: e.name.text,
        }));
        ref.typeOnly ||=
          !ref.defaultName &&
          elements.length > 0 &&
          elements.every((e) => e.isTypeOnly);
      }
      out.push(ref);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      out.push(importRef(node.arguments[0].text));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
});

/** The targets of `require('<literal>')`, in source order. */
export const requiresOf = (sf: ts.SourceFile): string[] =>
  callsOf(sf).flatMap(({ callee, receiver, node }) => {
    const [target] = node.arguments;
    return callee === 'require' &&
      receiver === null &&
      target &&
      ts.isStringLiteralLike(target)
      ? [target.text]
      : [];
  });

export const enclosingFunction = (n: ts.Node) => {
  let f = n.parent;
  while (f && !ts.isFunctionLike(f)) f = f.parent;
  return f;
};

/** `x` without `await`, parentheses, `as …`, `satisfies …` and `!`. */
export function unwrap(e: ts.Expression): ts.Expression {
  return ts.isAwaitExpression(e) ||
    ts.isParenthesizedExpression(e) ||
    ts.isAsExpression(e) ||
    ts.isSatisfiesExpression(e) ||
    ts.isNonNullExpression(e)
    ? unwrap(e.expression)
    : e;
}

export function objectKeys(node: ts.Node | undefined): string[] {
  if (!node || !ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((p) =>
    p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
      ? [p.name.text]
      : []
  );
}

/** `f` for `f(…)`, `g` for `obj.g(…)`, else nothing. */
const calleeName = (e: ts.Expression) => {
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) ? e.name.text : '';
};
const JOINS = new Set(['join', 'resolve']);

/** The module in an import or an export, `import('x')` (also as a type) or
 * `require('x')`. */
const isSpecifier = (node: ts.Node) => {
  const p = node.parent;
  if (ts.isCallExpression(p))
    return (
      p.expression.kind === ts.SyntaxKind.ImportKeyword ||
      calleeName(p.expression) === 'require'
    );
  return (
    ts.isImportDeclaration(p) ||
    ts.isExportDeclaration(p) ||
    (ts.isLiteralTypeNode(p) && ts.isImportTypeNode(p.parent))
  );
};

/** The paths a file or a part of it names, in source order: each string literal,
 * and the literals that follow each other in one call, joined with `/`. In a
 * `join` or a `resolve` those literals are parts and not paths of their own.
 * In a template string `$` stands for each value (`skills/$.md`). The path of
 * an import names code, unless it is a `.md` file. */
export const pathsIn = oncePer((root: ts.Node) => {
  const out: string[] = [];
  const inner = new Set<ts.Node>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) &&
      !inner.has(node) &&
      (!isSpecifier(node) || node.text.includes('.md'))
    )
      out.push(node.text);
    if (ts.isTemplateExpression(node))
      out.push(
        [node.head, ...node.templateSpans.map((s) => s.literal)]
          .map((part) => part.text)
          .join('$')
      );
    if (ts.isCallExpression(node)) {
      const isJoin = JOINS.has(calleeName(node.expression));
      let parts: ts.StringLiteralLike[] = [];
      const flush = () => {
        if (parts.length > 1) out.push(parts.map((p) => p.text).join('/'));
        if (parts.length > 1 && isJoin) parts.forEach((p) => inner.add(p));
        parts = [];
      };
      for (const a of node.arguments) {
        const isText = ts.isStringLiteralLike(a);
        if (isText) parts.push(a);
        // Nothing comes after a file name (`'a.md', 'utf8'`).
        if (!isText || posix.extname(a.text)) flush();
      }
      flush();
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
});

/** Calls whose callee is a name or `name.member`, in source order. */
export const callsOf = oncePer((sf: ts.SourceFile) => {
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
});

/** The same calls by the line they start on. */
export const callsByLine = oncePer((sf: ts.SourceFile) => {
  const out = new Map<number, CallRef[]>();
  for (const c of callsOf(sf)) {
    const line = out.get(c.line);
    if (line) line.push(c);
    else out.set(c.line, [c]);
  }
  return out;
});
