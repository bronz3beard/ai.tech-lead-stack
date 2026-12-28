/**
 * Whether a test or an eval surely runs something that leads to a call. It is
 * followed through the parts of the files that it uses: each variable, function
 * and class at the top of a file, and what that names. So a constant beside the
 * call is no way to it. What a part does with a name is not read. Pure.
 */
import ts from 'typescript';

import { callsByLine, lineOf, oncePer, unwrap } from './ast';
import { declaredAs } from './classify-provider';
import { reaches, resolveImport } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import {
  givenIn,
  isRun,
  loadsModule,
  partsOf,
  sureUses,
  type Use,
  valueNamesIn,
} from './sure-uses';

/** A call, with its line when that is known. */
export type Place = Pick<Touchpoint, 'file'> &
  Partial<Pick<Touchpoint, 'line'>>;

/** A name of another module, or the whole module without a name. */
type Imported = Pick<Use, 'specifier'> & Partial<Pick<Use, 'name'>>;
type Value = ts.Node | Imported;
const isPart = (value: Value): value is ts.Node => 'kind' in value;

interface Parts {
  /** What each name at the top of the file stands for, and what `declaredAs`
   * gives for it. */
  names: Map<string, { value: Value; declared: ts.Node | null | undefined }>;
  exported: Map<string, Value>;
  /** The modules whose exports it gives on. */
  givenOn: string[];
  /** The other statements at the top. */
  others: ts.Statement[];
}

const textOf = (e: ts.Node | undefined) =>
  e && ts.isStringLiteralLike(e) ? e.text : null;
/** The name before `as`, or the only one. */
const firstName = (e: ts.ImportOrExportSpecifier | ts.BindingElement) =>
  (e.propertyName ?? e.name).getText();
/** The key of all that `module.exports = …` gives. */
const WHOLE = '=';

const partsIn = oncePer((sf: ts.SourceFile): Parts => {
  const names: Parts['names'] = new Map();
  const exported: Parts['exported'] = new Map();
  const givenOn: string[] = [];
  const others: ts.Statement[] = [];
  /** `export { a as b }`: read once all names are known. */
  const later: ts.ExportSpecifier[] = [];

  const exportWhole = (value: ts.Expression) => {
    exported.set('default', value).set(WHOLE, value);
    if (ts.isObjectLiteralExpression(value))
      for (const p of value.properties)
        if (p.name) exported.set(p.name.getText(), p);
  };
  const declare = (d: ts.VariableDeclaration, isExported: boolean) => {
    const from = d.initializer && unwrap(d.initializer);
    const specifier =
      from && loadsModule(from) ? textOf(from.arguments[0]) : null;
    const elements = ts.isObjectBindingPattern(d.name) ? d.name.elements : [d];
    for (const e of elements)
      for (const { text } of givenIn(e.name)) {
        const value =
          specifier === null
            ? d
            : ts.isBindingElement(e)
              ? { specifier, name: firstName(e) }
              : { specifier };
        names.set(text, { value, declared: d });
        if (isExported) exported.set(text, value);
      }
  };
  const readImport = (st: ts.ImportDeclaration) => {
    const specifier = textOf(st.moduleSpecifier)!;
    const { name: whole, namedBindings: some } = st.importClause ?? {};
    const add = (local: ts.Identifier, name?: string) =>
      names.set(local.text, {
        value: { specifier, name },
        declared: undefined,
      });
    if (whole) add(whole, 'default');
    if (some && ts.isNamespaceImport(some)) add(some.name);
    else for (const e of some?.elements ?? []) add(e.name, firstName(e));
  };
  const readExport = (st: ts.ExportDeclaration) => {
    const specifier = textOf(st.moduleSpecifier);
    const { exportClause: some } = st;
    if (specifier === null)
      later.push(...(some && ts.isNamedExports(some) ? some.elements : []));
    else if (!some) givenOn.push(specifier);
    else if (ts.isNamespaceExport(some))
      exported.set(some.name.text, { specifier });
    else
      for (const e of some.elements)
        exported.set(e.name.text, { specifier, name: firstName(e) });
  };

  for (const st of sf.statements) {
    const has = (kind: ts.SyntaxKind) =>
      ts.canHaveModifiers(st) && !!st.modifiers?.some((m) => m.kind === kind);
    const isExported = has(ts.SyntaxKind.ExportKeyword);
    if (ts.isImportDeclaration(st)) readImport(st);
    else if (ts.isExportDeclaration(st)) readExport(st);
    else if (ts.isExportAssignment(st)) {
      if (st.isExportEquals) exportWhole(unwrap(st.expression));
      else exported.set('default', st.expression);
    } else if (ts.isVariableStatement(st))
      st.declarationList.declarations.forEach((d) => declare(d, isExported));
    else if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) {
      const declared = ts.isClassDeclaration(st) ? null : st;
      if (st.name) names.set(st.name.text, { value: st, declared });
      const isDefault = has(ts.SyntaxKind.DefaultKeyword);
      const name = isDefault ? 'default' : st.name?.text;
      if (isExported && name) exported.set(name, st);
    } else {
      // `module.exports = { ask }`, `exports.ask = …`
      const set = ts.isExpressionStatement(st) ? st.expression : null;
      const isSet = !!set && ts.isBinaryExpression(set);
      const to = isSet
        ? /^(?:module\.)?exports(?:\.(\w+))?$/.exec(set.left.getText())
        : null;
      if (!isSet || !to) others.push(st);
      else if (to[1]) exported.set(to[1], set.right);
      else exportWhole(unwrap(set.right));
    }
  }
  for (const e of later) {
    const found = names.get(firstName(e));
    if (found) exported.set(e.name.text, found.value);
  }
  return { names, exported, givenOn, others };
});

/** The parts of its own file, and of others, that a part names. */
const namedIn = oncePer((node: ts.Node) => {
  const { names } = partsIn(node.getSourceFile());
  const parts = new Set<ts.Node>();
  const uses: Use[] = [];
  /** `llm.ask`, for a whole module `llm`. */
  const addParts = (specifier: string, e: ts.Node) => {
    for (const { name } of partsOf(e)) uses.push({ specifier, name });
  };
  for (const id of valueNamesIn(node)) {
    const found = names.get(id.text);
    if (!found || declaredAs(id) !== found.declared) continue;
    const { value } = found;
    if (isPart(value)) parts.add(value);
    else if (value.name === undefined) addParts(value.specifier, id);
    else uses.push({ specifier: value.specifier, name: value.name });
  }
  const visit = (n: ts.Node): void => {
    const specifier = loadsModule(n) ? textOf(n.arguments[0]) : null;
    if (specifier !== null) addParts(specifier, n);
    ts.forEachChild(n, visit);
  };
  visit(node);
  return { parts, uses };
});

/** Each part of a file → the other statements that name it, for they may give it
 * more to run: `app.post('/ask', …)`. */
const statementsOn = oncePer((sf: ts.SourceFile) => {
  const out = new Map<ts.Node, ts.Statement[]>();
  for (const st of partsIn(sf).others)
    for (const part of namedIn(st).parts)
      out.set(part, [...(out.get(part) ?? []), st]);
  return out;
});

/** A name that a file here exports. */
interface Target {
  file: string;
  name: string;
  key: string;
}
const targetAt = (file: string, name: string): Target => ({
  file,
  name,
  key: `${file} ${name}`,
});

/** Whether a file surely runs something that leads to a call, by files that are
 * not in `without`. For one that is not parsed an import is enough. */
export function surelyRuns({
  graph,
  sources,
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  sources: ReadonlyMap<string, ts.SourceFile>;
}) {
  /** The names of files that a file, or a part of one, uses. Many tests go the
   * same ways, so each is looked up once. */
  const targets = new Map<string | ts.Node, Target[]>();
  const targetsOf = (by: string | ts.Node): Target[] => {
    const before = targets.get(by);
    if (before) return before;
    const from = typeof by === 'string' ? by : by.getSourceFile().fileName;
    const uses =
      typeof by === 'string' ? sureUses(sources.get(by)!) : namedIn(by).uses;
    const found = uses.flatMap(({ specifier, name }) => {
      const file = resolveImport({ from, specifier, files: sources });
      return file ? [targetAt(file, name)] : [];
    });
    targets.set(by, found);
    return found;
  };
  return ({
    from,
    without = new Set(),
  }: {
    from: string;
    without?: ReadonlySet<string>;
  }): ((to: Place) => boolean) => {
    /** The files that it loads, and the parts of files that it runs. */
    const seen = new Set<string | ts.Node>([from]);
    const partsOfFile = new Map<string, ts.Node[]>();
    const asked = new Set<string>();
    const use = ({ file, name, key }: Target): void => {
      if (without.has(file) || asked.has(key)) return;
      asked.add(key);
      seen.add(file);
      if (name === '') return;
      const { exported, givenOn } = partsIn(sources.get(file)!);
      const own = exported.get(name) ?? exported.get(WHOLE);
      const found = name === '*' ? [...exported.values()] : own ? [own] : [];
      const useFrom = (specifier: string, wanted: string) => {
        const to = resolveImport({ from: file, specifier, files: sources });
        if (to) use(targetAt(to, wanted));
      };
      for (const value of found)
        if (isPart(value)) seen.add(value);
        else useFrom(value.specifier, value.name ?? '*');
      if (!own) for (const to of givenOn) useFrom(to, name);
    };
    // The set grows while it is read.
    if (sources.has(from))
      for (const next of seen) {
        targetsOf(next).forEach(use);
        if (typeof next === 'string') continue;
        const sf = next.getSourceFile();
        const before = partsOfFile.get(sf.fileName);
        if (before) before.push(next);
        else partsOfFile.set(sf.fileName, [next]);
        for (const part of namedIn(next).parts) seen.add(part);
        for (const st of statementsOn(sf).get(next) ?? []) seen.add(st);
      }
    return ({ file, line }) => {
      // The file itself is what checks, not what is checked.
      if (file === from) return false;
      const sf = sources.get(file);
      if (!sources.has(from) || !sf || line === undefined)
        return reaches({ graph, from, to: file, without });
      // It runs when its file is loaded, or in a part that is used.
      const atLine = callsByLine(sf).get(line) ?? [];
      const lineAt = (position: number) =>
        sf.getLineAndCharacterOfPosition(position).line + 1;
      return (
        (seen.has(file) && atLine.some((c) => isRun(c.node))) ||
        (partsOfFile.get(file) ?? []).some(
          (part) => lineOf(sf, part) <= line && line <= lineAt(part.end)
        )
      );
    };
  };
}
