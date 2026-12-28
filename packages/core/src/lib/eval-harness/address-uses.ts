/**
 * Where an address that is written in the code goes: to a call that the scan
 * lists, to a request that it does not list, or to code that is not followed.
 * Followed by name from the address to the client, from there to the model, also
 * into other files. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, importsOf, oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { globalName, isError, isLog, nameOf, outerOf } from './checks';
import { bindingOf, declaredAs, literalText } from './classify-provider';
import { INFERENCE, NOT_INFERENCE } from './detect-signals';
import { importTargets } from './import-graph';
import type { Manifest } from './package-scripts';
import {
  importedAs,
  isPackage,
  namespaceValue,
  passedOn,
  type Sources,
  specifierOf,
} from './trace-client';
import { historyOf, isAssignment, isName } from './variables';

export interface AddressUses {
  /** The listed calls that ask it. */
  calls: Set<ts.Node>;
  /** A request that is not listed asks it. */
  isAsked: boolean;
  /** The files that use it in a way that is not followed. */
  lost: Set<string>;
}

/** What holds the address. `keys`: where it is in there: `['url']` for
 * `{ url: address }`. */
interface Value {
  at: ts.Node;
  keys: readonly string[];
  /** A client or a model that was made with the address. */
  isClient: boolean;
}

/** Every name in a file by its text, without those that only declare one. */
const namesOf = oncePer((sf: ts.SourceFile) => {
  const out = new Map<string, ts.Identifier[]>();
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && !isName(n)) {
      const same = out.get(n.text);
      if (same) same.push(n);
      else out.set(n.text, [n]);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
});

/** Whether a name stands for `value`, also through names that pass it on. */
function standsFor(id: ts.Identifier, value: ts.Node, sources: Sources) {
  let at: ts.Node | null | undefined = id;
  for (let steps = 8; at && ts.isIdentifier(at) && steps > 0; steps--) {
    const own = declaredAs(at);
    if (own === undefined) at = importedAs({ id: at, sources });
    else at = own && ts.isFunctionDeclaration(own) ? own : bindingOf(at);
    if (at === value) return true;
  }
  return false;
}

/** Methods that ask a text a question. */
const ASKS = /^(?:includes|indexOf|startsWith|endsWith|match)$/;
const COMPARES = /^(?:[!=]==?|[<>]=?|in|instanceof)$/;
/** `e` is only asked about: `if (e)`, `!e`, `e === x`, `typeof e`. */
const isQuestion = (e: ts.Node, p: ts.Node) =>
  ts.isIfStatement(p) ||
  ts.isPrefixUnaryExpression(p) ||
  ts.isTypeOfExpression(p) ||
  ts.isTypeQueryNode(p) ||
  (ts.isConditionalExpression(p) && p.condition === e) ||
  (ts.isBinaryExpression(p) && COMPARES.test(p.operatorToken.getText()));

/** The names under which other files get a variable or a function. */
function exportedAs(name: ts.Identifier): string[] {
  let holder: ts.Node = name.parent;
  while (ts.isBindingElement(holder) || ts.isObjectBindingPattern(holder))
    holder = holder.parent;
  if (ts.isVariableDeclaration(holder)) holder = holder.parent.parent;
  const isDefault = (m: ts.ModifierLike) =>
    m.kind === ts.SyntaxKind.DefaultKeyword;
  const words = ts.canHaveModifiers(holder) ? (holder.modifiers ?? []) : [];
  const isExported = words.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const listed = name
    .getSourceFile()
    .statements.flatMap((st) =>
      ts.isExportDeclaration(st) &&
      !st.moduleSpecifier &&
      st.exportClause &&
      ts.isNamedExports(st.exportClause)
        ? st.exportClause.elements
            .filter((e) => (e.propertyName ?? e.name).text === name.text)
            .map((e) => e.name.text)
        : []
    );
  if (!isExported) return enclosingFunction(name) ? [] : listed;
  return [words.some(isDefault) ? 'default' : name.text, ...listed];
}

const keyOf = (n: ts.PropertyName) =>
  ts.isComputedPropertyName(n) ? undefined : n.text;

/** The string that starts at `at`. */
function stringAt(sf: ts.SourceFile, at: number): ts.Node {
  let n: ts.Node = sf;
  while (!(ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)))
    n = ts.forEachChild(n, (c) =>
      c.getStart(sf) <= at && at < c.end ? c : undefined
    )!;
  return n;
}

export function addressUses({
  sources,
  listed,
  manifests,
}: {
  sources: Sources;
  /** The calls that are places of their own. */
  listed: ReadonlySet<ts.Node>;
  manifests: readonly Manifest[];
}): (address: { sf: ts.SourceFile; at: number }) => AddressUses {
  const targets = importTargets({ sources, manifests });
  /** A function of a package or of the language gives what it makes of it. */
  const isMaker = (call: ts.CallExpression | ts.NewExpression) => {
    let root = unwrap(call.expression);
    while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
    const from = ts.isIdentifier(root) ? specifierOf(root) : undefined;
    return from === undefined
      ? /^(?:URL|String)$/.test(globalName(call))
      : isPackage(from);
  };

  return ({ sf, at: start }) => {
    const out: AddressUses = {
      calls: new Set(),
      isAsked: false,
      lost: new Set(),
    };
    const done = new Set<ts.Node>();
    const lose = (n: ts.Node) => !!out.lost.add(n.getSourceFile().fileName);
    const some = (values: readonly Value[]) =>
      values.map(follow).some((isUsed) => isUsed);

    /** Where a name is read, here and in the files that import it. */
    const readsOf = (name: ts.Identifier, v: Value): boolean => {
      const { parent } = name;
      const fn = ts.isFunctionDeclaration(parent) && parent;
      const here = fn
        ? (namesOf(name.getSourceFile()).get(name.text) ?? []).filter(
            (id) => declaredAs(id) === fn
          )
        : historyOf(name).read;
      const value = ts.isVariableDeclaration(parent) && parent.initializer;
      const isUsed = some(here.map((at) => ({ ...v, at })));
      const names = exportedAs(name);
      return (
        (names.length > 0 &&
          elsewhere({ v, value: fn || value || name, names })) ||
        isUsed
      );
    };
    /** Where the files that import a value read it. */
    const elsewhere = ({
      v,
      value,
      names,
    }: {
      v: Value;
      value: ts.Node;
      names: readonly string[];
    }): boolean => {
      const home = value.getSourceFile();
      const isUsed = [...sources.values()].flatMap((sf) => {
        const ids = namesOf(sf);
        const readIn = (local: string) =>
          (ids.get(local) ?? []).filter((id) => declaredAs(id) === undefined);
        return importsOf(sf).flatMap((ref) => {
          const { specifier, named, defaultName, namespace } = ref;
          const mayGive =
            !ref.typeOnly &&
            targets(sf.fileName, specifier).some(
              (f) => f === home.fileName || passedOn(sources.get(f)!).length > 0
            );
          if (!mayGive) return [];
          const locals = defaultName
            ? [...named, { local: defaultName, imported: 'default' }]
            : named;
          // `await import('./models')` names nothing here.
          if (locals.length === 0 && !namespace)
            return (
              names.some((name) => ids.has(name)) &&
              !passedOn(sf).includes(specifier) &&
              lose(sf)
            );
          const byName = locals.map(({ local, imported }) => {
            const read = readIn(local);
            if (read.length === 0) return false;
            if (standsFor(read[0], value, sources))
              return some(read.map((at) => ({ ...v, at })));
            const isOther = importedAs({ id: read[0], sources });
            return names.includes(imported) && !isOther && lose(sf);
          });
          const byFile = (namespace ? readIn(namespace) : []).map((id) => {
            const { parent } = id;
            const member = ts.isPropertyAccessExpression(parent) && parent.name;
            if (!member) return lose(sf);
            const to = namespaceValue(id, member.text, sources);
            if (to === value) return follow({ ...v, at: parent });
            return names.includes(member.text) && !to && lose(sf);
          });
          return [...byName, ...byFile];
        });
      });
      return isUsed.some(Boolean);
    };
    /** Where `this.name` is read in its class. */
    const fieldOf = (name: string, v: Value) => {
      let owner: ts.Node | undefined = v.at;
      while (owner && !ts.isClassLike(owner)) owner = owner.parent;
      const read: Value[] = [];
      const visit = (n: ts.Node): void => {
        const isRead =
          ts.isPropertyAccessExpression(n) &&
          n.expression.kind === ts.SyntaxKind.ThisKeyword &&
          n.name.text === name &&
          !(isAssignment(n.parent) && n.parent.left === n);
        if (isRead) read.push({ ...v, at: n });
        ts.forEachChild(n, visit);
      };
      if (owner) visit(owner);
      return read.length > 0 ? some(read) : lose(v.at);
    };
    const bind = (name: ts.BindingName, v: Value): boolean => {
      if (ts.isIdentifier(name)) return readsOf(name, v);
      if (ts.isArrayBindingPattern(name)) return lose(name);
      return name.elements
        .map((e) => {
          if (e.dotDotDotToken) return lose(e);
          const key = e.propertyName ? keyOf(e.propertyName) : e.name.getText();
          const isIt = v.keys.length === 0 || key === v.keys[0];
          return isIt && bind(e.name, { ...v, keys: v.keys.slice(1) });
        })
        .some(Boolean);
    };
    /** `f(address)`, `new F({ url: address })`. */
    const give = (
      call: ts.CallExpression | ts.NewExpression,
      v: Value
    ): boolean => {
      if (isLog(call as ts.Node) || isError(call)) return false;
      const i = call.arguments?.indexOf(v.at as ts.Expression) ?? -1;
      if (listed.has(call)) {
        if (i !== 0 || v.keys[0] !== 'model') return lose(call);
        return !!out.calls.add(call);
      }
      if (ts.isCallExpression(call)) {
        const fn = functionBehind(call.expression, sources);
        const to = fn?.parameters[i];
        const isPlain = !call.arguments.slice(0, i).some(ts.isSpreadElement);
        if (to && isPlain && !to.dotDotDotToken) return bind(to.name, v);
      }
      const isLeft = ts.isExpressionStatement(outerOf(call).parent);
      if (isLeft || !isMaker(call)) return lose(call);
      const isUsed = follow({ at: call, keys: [], isClient: true });
      // `await run({ model })` may ask it, whatever becomes of the answer.
      const isRun = v.isClient || ts.isAwaitExpression(outerOf(call).parent);
      return isUsed || (isRun && lose(call));
    };
    /** What a function gives back goes where the function is called. */
    const giveBack = (from: ts.Node, v: Value): boolean => {
      const fn = enclosingFunction(from);
      if (fn && ts.isFunctionDeclaration(fn) && fn.name)
        return readsOf(fn.name, v);
      return fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
        ? follow({ ...v, at: fn })
        : lose(from);
    };

    /** Follows a value to where it ends; false when nothing uses it. */
    function follow(value: Value): boolean {
      const at = outerOf(value.at);
      const v = { ...value, at };
      const { keys } = v;
      if (done.has(at)) return true;
      done.add(at);
      const p = at.parent;
      if (ts.isAwaitExpression(p)) return follow({ ...v, at: p });
      if (isQuestion(at, p) || ts.isExpressionStatement(p)) return false;
      if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
        const url = p.arguments?.[0];
        const isRequest = ts.isCallExpression(p) && !listed.has(p) && url;
        if (isRequest && !ts.isObjectLiteralExpression(unwrap(url))) {
          if (NOT_INFERENCE.test(url.getText())) return false;
          if (nameOf(p.expression) === 'fetch' || INFERENCE.test(url.getText()))
            return (out.isAsked = true);
        }
        if (p.expression !== at) return give(p, v);
        if (listed.has(p)) return !!out.calls.add(p);
        if (ASKS.test(nameOf(p.expression))) return false;
        // `local('id')` is a model; `agent.run('…')` may be the answer of one.
        return follow({ ...v, at: p }) || (!ts.isIdentifier(at) && lose(p));
      }
      if (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) {
        if (p.expression !== at) return lose(p);
        const key = ts.isPropertyAccessExpression(p)
          ? p.name.text
          : literalText(p.argumentExpression);
        const isOther = keys.length > 0 && key !== null && key !== keys[0];
        return !isOther && follow({ ...v, at: p, keys: keys.slice(1) });
      }
      if (
        ts.isShorthandPropertyAssignment(p) ||
        (ts.isPropertyAssignment(p) && p.initializer === at)
      ) {
        const key = keyOf(p.name);
        if (key === undefined) return lose(p);
        return follow({ ...v, at: p.parent, keys: [key, ...keys] });
      }
      if (ts.isSpreadAssignment(p) && keys.length > 0)
        return follow({ ...v, at: p.parent });
      if (ts.isTemplateSpan(p)) return follow({ ...v, at: p.parent });
      if (isAssignment(p)) {
        if (ts.isIdentifier(p.left)) return bind(p.left, v);
        const isField =
          ts.isPropertyAccessExpression(p.left) &&
          p.left.expression.kind === ts.SyntaxKind.ThisKeyword;
        return isField ? fieldOf(nameOf(p.left), v) : lose(p);
      }
      if (ts.isBinaryExpression(p) || ts.isConditionalExpression(p))
        return follow({ ...v, at: p });
      if (ts.isVariableDeclaration(p)) return bind(p.name, v);
      if (ts.isParameter(p)) {
        const isField = p.modifiers && ts.isIdentifier(p.name);
        const inClass = isField && fieldOf(p.name.getText(), v);
        return bind(p.name, v) || !!inClass;
      }
      if (ts.isPropertyDeclaration(p)) return fieldOf(keyOf(p.name) ?? '', v);
      if (ts.isReturnStatement(p)) return giveBack(p, v);
      if (ts.isArrowFunction(p)) return follow({ ...v, at: p });
      if (ts.isExportAssignment(p))
        return elsewhere({ v, value: p.expression, names: ['default'] });
      return lose(p);
    }
    follow({ at: stringAt(sf, start), keys: [], isClient: false });
    return out;
  };
}
