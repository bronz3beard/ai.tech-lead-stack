/**
 * Which SDK client an expression stands for, from the syntax tree: a client
 * built in place, held in a `const` or a class field, or exported by one file
 * imported relatively. Anything else cannot be traced, and the caller names
 * the file instead of guessing.
 */
import ts from 'typescript';

import { PARSED_SDKS, type ParsedSdk } from '../stack/ai-rules';
import { importsOf, oncePer, unwrap } from './ast';
import { bindingOf, type Candidate, isLocalUrl } from './classify-provider';
import { endpointIn } from './detect-signals';
import { resolveImport } from './import-graph';
import { findOption, valueOf } from './options';

export type Sources = ReadonlyMap<string, ts.SourceFile>;

/** What a name leads to: an expression, or an export of a package. */
export type Origin =
  | { node: ts.Expression; sf: ts.SourceFile; hops: number }
  | { specifier: string; name: string };

export interface Client {
  sdk: ParsedSdk;
  /** Null for a package's ready-made client. */
  created: ts.NewExpression | null;
  /** The file that builds it. */
  file: string;
}

export const sdkOf = (specifier: string) =>
  PARSED_SDKS.find((s) => s.entries.includes(specifier));
/** Not a relative path nor a usual path alias (`@/lib`, `~/lib`, `#lib`). */
export const isPackage = (specifier: string) =>
  !/^(?:[./~#]|@\/)/.test(specifier);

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

/** The one value `this.name` gets in its class, else null. */
function fieldValue(e: ts.PropertyAccessExpression): ts.Expression | null {
  let owner: ts.Node | undefined = e.parent;
  while (owner && !ts.isClassLike(owner)) owner = owner.parent;
  const values = owner && fieldValues(owner).get(e.name.text);
  return values?.length === 1 ? values[0] : null;
}

/** What a file exports by name: a `const` or a default value. */
const exportsOf = oncePer((sf: ts.SourceFile) => {
  const out = new Map<string, ts.Expression>();
  const add = (name: string, value: ts.Expression | undefined) => {
    if (value && !out.has(name)) out.set(name, value);
  };
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st) && !st.isExportEquals)
      add('default', st.expression);
    if (
      ts.isVariableStatement(st) &&
      st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
      st.declarationList.flags & ts.NodeFlags.Const
    )
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name)) add(d.name.text, d.initializer);
    if (
      ts.isExportDeclaration(st) &&
      !st.moduleSpecifier &&
      st.exportClause &&
      ts.isNamedExports(st.exportClause)
    )
      for (const e of st.exportClause.elements) {
        const local = e.propertyName ?? e.name;
        if (ts.isIdentifier(local)) add(e.name.text, local);
      }
  }
  return out;
});

/** The import that binds `local` in a file. */
export function importOf(sf: ts.SourceFile, local: string) {
  for (const ref of importsOf(sf)) {
    if (ref.defaultName === local) return { ref, name: 'default' };
    const named = ref.named.find((n) => n.local === local);
    if (named) return { ref, name: named.imported };
  }
  return null;
}

/** Where a name is imported from, also one for a whole file. */
export const specifierOf = (id: ts.Identifier): string | undefined =>
  importsOf(id.getSourceFile()).find(
    (r) =>
      r.defaultName === id.text ||
      r.namespace === id.text ||
      r.named.some((n) => n.local === id.text)
  )?.specifier;

interface Imported {
  id: ts.Identifier;
  sources: Sources;
}
/** The scanned file that an imported name comes from. */
export function importedFile({ id, sources }: Imported) {
  const sf = id.getSourceFile();
  const specifier = specifierOf(id);
  const file =
    specifier &&
    resolveImport({ from: sf.fileName, specifier, files: sources });
  return file ? sources.get(file) : undefined;
}
/** The value of an imported name, when a scanned file exports it. */
export function importedValue(from: Imported): ts.Expression | undefined {
  const file = importedFile(from);
  const as = importOf(from.id.getSourceFile(), from.id.text);
  return file && as ? exportsOf(file).get(as.name) : undefined;
}

/** Follows names to what they stand for; at most `hops` relative imports. */
export function originOf({
  node,
  sf,
  sources,
  hops,
  steps = 8,
}: {
  node: ts.Expression;
  sf: ts.SourceFile;
  sources: Sources;
  hops: number;
  steps?: number;
}): Origin | null {
  if (steps === 0) return null;
  const x = unwrap(node);
  const follow = (next: ts.Expression) =>
    originOf({ node: next, sf, sources, hops, steps: steps - 1 });
  if (
    ts.isPropertyAccessExpression(x) &&
    x.expression.kind === ts.SyntaxKind.ThisKeyword
  ) {
    const value = fieldValue(x);
    return value && follow(value);
  }
  if (!ts.isIdentifier(x)) return { node: x, sf, hops };
  const init = bindingOf(x);
  if (init !== undefined) return init && follow(init);
  const from = importOf(sf, x.text);
  if (!from) return null;
  const { specifier } = from.ref;
  if (isPackage(specifier)) return { specifier, name: from.name };
  const value = hops > 0 ? importedValue({ id: x, sources }) : undefined;
  return value
    ? originOf({
        node: value,
        sf: value.getSourceFile(),
        sources,
        hops: hops - 1,
        steps: steps - 1,
      })
    : null;
}

/** The imported name an expression starts from: `o` of `o.chat`, also when `o`
 * is a `const` or a field made by a call (`const o = getClient()`). */
export function importBehind(
  sf: ts.SourceFile,
  e: ts.Expression,
  steps = 8
): ReturnType<typeof importOf> {
  const x = unwrap(e);
  if (steps === 0) return null;
  if (ts.isIdentifier(x)) {
    const init = bindingOf(x);
    if (init) return importBehind(sf, init, steps - 1);
    return init === undefined ? importOf(sf, x.text) : null;
  }
  if (ts.isPropertyAccessExpression(x)) {
    const field =
      x.expression.kind === ts.SyntaxKind.ThisKeyword ? fieldValue(x) : null;
    return importBehind(sf, field ?? x.expression, steps - 1);
  }
  return ts.isCallExpression(x) || ts.isNewExpression(x)
    ? importBehind(sf, x.expression, steps - 1)
    : null;
}

/** The specifiers a file passes names on from: `export … from './x'`, or an
 * import it exports again. */
export const passedOn = oncePer((sf: ts.SourceFile): string[] =>
  sf.statements.flatMap((st) => {
    if (!ts.isExportDeclaration(st)) return [];
    if (st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier))
      return [st.moduleSpecifier.text];
    if (!st.exportClause || !ts.isNamedExports(st.exportClause)) return [];
    return st.exportClause.elements.flatMap((e) => {
      const from = importOf(sf, (e.propertyName ?? e.name).text);
      return from ? [from.ref.specifier] : [];
    });
  })
);

/** The client an origin is; 'other' for an object known to be something else;
 * null when it cannot be told. */
export function clientOf({
  origin,
  file,
  sources,
}: {
  origin: Origin | null;
  /** Where the client's name is used. */
  file: string;
  sources: Sources;
}): Client | 'other' | null {
  if (!origin) return null;
  if ('specifier' in origin) {
    const sdk = sdkOf(origin.specifier);
    if (!sdk) return null;
    return sdk.defaultIsClient && origin.name === 'default'
      ? { sdk, created: null, file }
      : null;
  }
  const { node, sf, hops } = origin;
  if (!ts.isNewExpression(node)) return null;
  const cls = originOf({ node: node.expression, sf, sources, hops });
  if (!cls || !('specifier' in cls)) return null;
  const sdk = sdkOf(cls.specifier);
  if (!sdk) return 'other';
  return sdk.clients.includes(cls.name)
    ? { sdk, created: node, file: sf.fileName }
    : null;
}

/** Provider and locality of a client, from the address it is given. An address
 * that cannot be read is `unknown`, never a guess. */
export function clientProvider({
  sdk,
  created,
}: Pick<Client, 'sdk' | 'created'>): Candidate {
  const options = created?.arguments?.[0];
  const other = sdk.provider === 'openai' ? 'openai-compatible' : sdk.provider;
  const found = sdk.address.map((path) => findOption(options, path));
  const address = found.find((f) => f.value)?.value;
  if (found.some((f) => !f.seen)) return { name: other, locality: 'unknown' };
  if (!address) return { name: sdk.provider, locality: sdk.locality };
  const url = valueOf(address);
  if (isLocalUrl(url)) return { name: other, locality: 'local' };
  const host = ts.isStringLiteralLike(url) ? endpointIn(url.text) : null;
  return host
    ? { name: host.name, locality: host.locality }
    : { name: other, locality: 'unknown' };
}
