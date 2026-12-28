/**
 * Where an address that is written in the code goes: to a call that the scan
 * lists, to a request that it does not list, or to code that is not followed.
 * Followed by name from the address to the client, from there to the model, also
 * into other files. TypeScript AST only, pure.
 */
import ts from 'typescript';

import {
  enclosingFunction,
  importsOf,
  oncePer,
  requiresOf,
  unwrap,
} from './ast';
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
import { historyOf, isAssignment, isName, writtenAt } from './variables';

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
  /** Only the class itself can read the first key. */
  isPrivate?: boolean;
}
/** The key of what `new` makes of a class. */
const MADE = 'new ()';
/** More keys than this come from a function that calls itself. */
const MOST_KEYS = 8;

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

type Owner = ts.ClassLikeDeclaration | ts.ObjectLiteralExpression;
/** What `this` is in `n`: of a class, or the object with the method. */
function ownerOf(n: ts.Node): Owner | undefined {
  for (let c = n, p = n.parent; p; c = p, p = p.parent) {
    if (ts.isClassLike(p)) return p;
    const isMethod =
      ts.isMethodDeclaration(c) ||
      ts.isAccessor(c) ||
      (ts.isPropertyAssignment(c) &&
        ts.isFunctionExpression(unwrap(c.initializer)));
    if (isMethod && ts.isObjectLiteralExpression(p)) return p;
  }
  return undefined;
}
/** Each `this` and `super.x` in a file by its owner. */
const selvesOf = oncePer((sf: ts.SourceFile) => {
  const out = new Map<Owner | undefined, ts.Node[]>();
  const visit = (n: ts.Node): void => {
    const isSuper =
      n.kind === ts.SyntaxKind.SuperKeyword &&
      ts.isPropertyAccessExpression(n.parent);
    if (n.kind === ts.SyntaxKind.ThisKeyword || isSuper) {
      const owner = ownerOf(n);
      out.set(owner, [...(out.get(owner) ?? []), n]);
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

/** `this.ask.bind(this)`: a method of the same class. */
const BINDS = /^this\.#?\w+\.(?:bind|call|apply)$/;
/** Methods that ask a text a question. */
const ASKS = /^(?:includes|indexOf|startsWith|endsWith|match)$/;
const COMPARES = /^(?:[!=]==?|[<>]=?|in|instanceof)$/;
/** `e` is only asked about: `if (e)`, `!e`, `e === x`, `typeof e`. */
const isQuestion = (e: ts.Node, p: ts.Node) =>
  ts.isIfStatement(p) ||
  ts.isPrefixUnaryExpression(p) ||
  ts.isTypeOfExpression(p) ||
  ts.isTypeNode(p) ||
  (ts.isConditionalExpression(p) && p.condition === e) ||
  (ts.isBinaryExpression(p) && COMPARES.test(p.operatorToken.getText()));

/** The names under which `export { … }` of a file gives a name on. */
const listedAs = (sf: ts.SourceFile, name: string) =>
  sf.statements.flatMap((st) =>
    ts.isExportDeclaration(st) &&
    !st.moduleSpecifier &&
    st.exportClause &&
    ts.isNamedExports(st.exportClause)
      ? st.exportClause.elements
          .filter((e) => (e.propertyName ?? e.name).text === name)
          .map((e) => e.name.text)
      : []
  );
/** `export * as models from './models'`. */
const givesWhole = (sf: ts.SourceFile, specifier: string) =>
  sf.statements.some(
    (st) =>
      ts.isExportDeclaration(st) &&
      st.exportClause &&
      ts.isNamespaceExport(st.exportClause) &&
      (st.moduleSpecifier as ts.StringLiteral).text === specifier
  );

/** Code in another file format that is not parsed, but that can import. */
const COMPONENT = /\.(?:vue|svelte)$/;
const IMPORTED = /\b(?:from|import)\s*\(?\s*['"]([^'"\n]+)['"]/g;

/** The names under which other files get a variable, a function or a class. */
function exportedAs(name: ts.Identifier): string[] {
  let holder: ts.Node = name.parent;
  while (ts.isBindingElement(holder) || ts.isObjectBindingPattern(holder))
    holder = holder.parent;
  if (ts.isVariableDeclaration(holder)) holder = holder.parent.parent;
  const isDefault = (m: ts.ModifierLike) =>
    m.kind === ts.SyntaxKind.DefaultKeyword;
  const words = ts.canHaveModifiers(holder) ? (holder.modifiers ?? []) : [];
  const isExported = words.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const listed = listedAs(name.getSourceFile(), name.text);
  if (!isExported) return enclosingFunction(name) ? [] : listed;
  return [words.some(isDefault) ? 'default' : name.text, ...listed];
}

const keyOf = (n: ts.PropertyName) =>
  ts.isComputedPropertyName(n) ? undefined : n.text;

type Holder =
  ts.VariableDeclaration | ts.ParameterDeclaration | ts.PropertyDeclaration;
const isHolder = (n: ts.Node): n is Holder =>
  ts.isVariableDeclaration(n) ||
  ts.isParameter(n) ||
  ts.isPropertyDeclaration(n);

/** Whether a member of a class belongs to the class itself, and whether only
 * the class can read it. */
function kindOf(owner: ts.ClassLikeDeclaration, name: string) {
  const members = owner.members.flatMap(
    (m): readonly (ts.ClassElement | ts.ParameterDeclaration)[] =>
      ts.isConstructorDeclaration(m)
        ? m.parameters.filter((p) => p.modifiers)
        : [m]
  );
  const own = members.find(
    (m) => m.name && ts.isPropertyName(m.name) && keyOf(m.name) === name
  );
  const words = own && ts.canHaveModifiers(own) ? (own.modifiers ?? []) : [];
  const has = (kind: ts.SyntaxKind) => words.some((m) => m.kind === kind);
  return {
    isStatic: has(ts.SyntaxKind.StaticKeyword),
    isPrivate:
      name.startsWith('#') ||
      has(ts.SyntaxKind.PrivateKeyword) ||
      has(ts.SyntaxKind.ProtectedKeyword),
  };
}

/** The name that an expression starts with: `a` of `a.b.c`. */
function firstOf(e: ts.Expression): ts.Identifier | undefined {
  let first = unwrap(e);
  while (ts.isPropertyAccessExpression(first)) first = unwrap(first.expression);
  return ts.isIdentifier(first) ? first : undefined;
}

/** The class that a class extends: null when it is not found, undefined for
 * none or one of a package or of the language. */
function aboveOf(at: ts.ClassLikeDeclaration, sources: Sources) {
  const name = at.heritageClauses?.find(
    (h) => h.token === ts.SyntaxKind.ExtendsKeyword
  )?.types[0].expression;
  if (!name) return undefined;
  const own = at
    .getSourceFile()
    .statements.find(
      (st) => ts.isClassDeclaration(st) && st.name?.text === name.getText()
    );
  const above =
    own ?? (ts.isIdentifier(name) && importedAs({ id: name, sources }));
  if (above && ts.isClassDeclaration(above)) return above;
  const first = firstOf(name);
  if (!first) return null;
  const from = specifierOf(first);
  const isOther = from ? isPackage(from) : declaredAs(first) === undefined;
  return isOther ? undefined : null;
}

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
  texts,
  listed,
  manifests,
}: {
  sources: Sources;
  /** The code that is not parsed. */
  texts: readonly { file: string; text: string }[];
  /** The calls that are places of their own. */
  listed: ReadonlySet<ts.Node>;
  manifests: readonly Manifest[];
}): (address: { sf: ts.SourceFile; at: number }) => AddressUses {
  const targets = importTargets({ sources, manifests });
  const components = texts
    .filter(({ file }) => COMPONENT.test(file))
    .map(({ file, text }) => ({
      file,
      text,
      specifiers: [...text.matchAll(IMPORTED)].map((m) => m[1]),
    }));
  /** A function of a package or of the language gives what it makes of it. */
  const isMaker = (call: ts.CallExpression | ts.NewExpression) => {
    const first = firstOf(call.expression);
    const from = first && specifierOf(first);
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
    const done = new Map<ts.Node, Set<string>>();
    /** Who gets an object cannot read what is private in it. */
    const loseIn = (v: Value, file: string) =>
      !v.isPrivate && !!out.lost.add(file);
    const lose = (v: Value, n: ts.Node) =>
      loseIn(v, n.getSourceFile().fileName);
    const some = (values: readonly Value[]) =>
      values.map(follow).some((isUsed) => isUsed);

    /** Where a name is read, here and in the files that import it. */
    const readsOf = (name: ts.Identifier, v: Value): boolean => {
      const { parent } = name;
      const isClass = ts.isClassDeclaration(parent);
      const fn = (isClass || ts.isFunctionDeclaration(parent)) && parent;
      const here = fn
        ? (namesOf(name.getSourceFile()).get(name.text) ?? []).filter(
            (id) => declaredAs(id) === (isClass ? null : fn)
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
      const mayGive = (from: string, specifier: string) =>
        targets(from, specifier).some(
          (f) => f === home.fileName || passedOn(sources.get(f)!).length > 0
        );
      /** Whether the text of a file that loads it by no name may read it. */
      const mayRead = (text: string) =>
        names.some((name) => name === 'default' || text.includes(name));
      for (const { file, text, specifiers } of components)
        if (mayRead(text) && specifiers.some((s) => mayGive(file, s)))
          loseIn(v, file);
      const isUsed = [...sources.values()].flatMap((sf) => {
        const isRequired = requiresOf(sf).some((s) => mayGive(sf.fileName, s));
        if (isRequired && mayRead(sf.text)) lose(v, sf);
        const ids = namesOf(sf);
        const readIn = (local: string) =>
          (ids.get(local) ?? []).filter((id) => declaredAs(id) === undefined);
        return importsOf(sf).flatMap((ref) => {
          const { specifier, named, defaultName, namespace } = ref;
          if (ref.typeOnly || !mayGive(sf.fileName, specifier)) return [];
          const locals = defaultName
            ? [...named, { local: defaultName, imported: 'default' }]
            : named;
          // `await import('./models')` names nothing here.
          if (locals.length === 0 && !namespace) {
            const isLost = passedOn(sf).includes(specifier)
              ? givesWhole(sf, specifier)
              : mayRead(sf.text);
            return isLost && lose(v, sf);
          }
          if (namespace && listedAs(sf, namespace).length > 0) lose(v, sf);
          const byName = locals.map(({ local, imported }) => {
            const read = readIn(local);
            if (read.length === 0) return false;
            if (standsFor(read[0], value, sources))
              return some(read.map((at) => ({ ...v, at })));
            const isOther = importedAs({ id: read[0], sources });
            return names.includes(imported) && !isOther && lose(v, sf);
          });
          const byFile = (namespace ? readIn(namespace) : []).map((id) => {
            const { parent } = id;
            const member = ts.isPropertyAccessExpression(parent) && parent.name;
            if (!member) return lose(v, sf);
            const to = namespaceValue(id, member.text, sources);
            if (to === value) return follow({ ...v, at: parent });
            return names.includes(member.text) && !to && lose(v, sf);
          });
          return [...byName, ...byFile];
        });
      });
      return isUsed.some(Boolean);
    };
    const inObject = (at: ts.ObjectLiteralExpression, v: Value): boolean => {
      const own = selvesOf(at.getSourceFile()).get(at) ?? [];
      const isUsed = some(own.map((self) => ({ ...v, at: self })));
      return follow({ ...v, at }) || isUsed;
    };
    /** Where a class and what is made of it are read, also in the classes above
     * and below it. */
    const inClass = (at: ts.ClassLikeDeclaration, v: Value): boolean => {
      const keys = v.keys[0] === MADE ? v.keys.slice(1) : v.keys;
      const own: ts.Node[] = [];
      let above: ts.ClassLikeDeclaration | null | undefined = at;
      for (let steps = 8; above && steps > 0; steps--) {
        own.push(...(selvesOf(above.getSourceFile()).get(above) ?? []));
        above = aboveOf(above, sources);
      }
      if (above === null) lose(v, at);
      const isUsed = some(own.map((self) => ({ ...v, at: self, keys })));
      if (ts.isClassExpression(at)) return follow({ ...v, at }) || isUsed;
      const isRead = at.name
        ? readsOf(at.name, v)
        : elsewhere({ v, value: at, names: ['default'] });
      return isRead || isUsed;
    };
    /** Where a member of a class or an object is read. */
    const memberOf = ({
      owner,
      name,
      v,
    }: {
      owner: Owner | undefined;
      name: string | undefined;
      v: Value;
    }): boolean => {
      if (!owner || name === undefined) return lose(v, v.at);
      const keys = [name, ...v.keys];
      if (ts.isObjectLiteralExpression(owner))
        return inObject(owner, { ...v, keys });
      const { isStatic, isPrivate } = kindOf(owner, name);
      return inClass(owner, {
        ...v,
        keys: isStatic ? keys : [MADE, ...keys],
        isPrivate,
      });
    };
    const bind = (name: ts.BindingName, v: Value): boolean => {
      if (ts.isIdentifier(name)) return readsOf(name, v);
      if (ts.isArrayBindingPattern(name)) return lose(v, name);
      return name.elements
        .map((e) => {
          if (e.dotDotDotToken) return lose(v, e);
          const key = e.propertyName ? keyOf(e.propertyName) : e.name.getText();
          const isIt = v.keys.length === 0 || key === v.keys[0];
          const inner = { ...v, keys: v.keys.slice(1), isPrivate: false };
          return isIt && bind(e.name, inner);
        })
        .some(Boolean);
    };
    /** `to = address`. */
    const set = (to: ts.Expression, v: Value): boolean => {
      if (ts.isIdentifier(to)) {
        const name = writtenAt(to);
        return bind(name && ts.isIdentifier(name) ? name : to, v);
      }
      const isField =
        ts.isPropertyAccessExpression(to) &&
        to.expression.kind === ts.SyntaxKind.ThisKeyword;
      return isField
        ? memberOf({ owner: ownerOf(to), name: to.name.text, v })
        : lose(v, to);
    };
    /** `f(address)`, `new F({ url: address })`. */
    const give = (
      call: ts.CallExpression | ts.NewExpression,
      v: Value
    ): boolean => {
      if (isLog(call as ts.Node) || isError(call)) return false;
      const isSelf = v.at.kind === ts.SyntaxKind.ThisKeyword;
      if (isSelf && BINDS.test(call.expression.getText())) return false;
      const i = call.arguments?.indexOf(v.at as ts.Expression) ?? -1;
      if (listed.has(call)) {
        if (i !== 0 || v.keys[0] !== 'model') return lose(v, call);
        return !!out.calls.add(call);
      }
      if (ts.isCallExpression(call)) {
        const fn = functionBehind(call.expression, sources);
        const to = fn?.parameters[i];
        const isPlain = !call.arguments.slice(0, i).some(ts.isSpreadElement);
        if (to && isPlain && !to.dotDotDotToken) return bind(to.name, v);
      }
      const isLeft = ts.isExpressionStatement(outerOf(call).parent);
      if (isLeft || v.isPrivate || !isMaker(call)) return lose(v, call);
      const isUsed = follow({ at: call, keys: [], isClient: true });
      // `await run({ model })` may ask it, whatever becomes of the answer.
      const isRun = v.isClient || ts.isAwaitExpression(outerOf(call).parent);
      return isUsed || (isRun && lose(v, call));
    };
    /** What a function gives back goes where the function is called. */
    const giveBack = (from: ts.Node, v: Value): boolean => {
      const fn = enclosingFunction(from);
      if (fn && ts.isFunctionDeclaration(fn) && fn.name)
        return readsOf(fn.name, v);
      if (fn && (ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn)))
        return memberOf({ owner: ownerOf(fn), name: keyOf(fn.name), v });
      return fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
        ? follow({ ...v, at: fn })
        : lose(v, from);
    };

    /** Where a variable, a parameter or a field is read. */
    const hold = (p: Holder, v: Value): boolean => {
      if (ts.isPropertyDeclaration(p))
        return memberOf({ owner: p.parent, name: keyOf(p.name), v });
      const isField = ts.isParameter(p) && p.modifiers;
      const field = { owner: ownerOf(p), name: p.name.getText(), v };
      const isRead = isField && ts.isIdentifier(p.name) && memberOf(field);
      return bind(p.name, v) || !!isRead;
    };

    /** Follows a value to where it ends; false when nothing uses it. */
    function follow(value: Value): boolean {
      const at = outerOf(value.at);
      const v = { ...value, at };
      const { keys } = v;
      const seen = done.get(at) ?? new Set();
      if (seen.has(keys.join())) return true;
      if (keys.length > MOST_KEYS) return lose(v, at);
      done.set(at, seen.add(keys.join()));
      const p = at.parent;
      if (ts.isAwaitExpression(p)) return follow({ ...v, at: p });
      if (ts.isExpressionWithTypeArguments(p)) {
        const { parent: below, token } = p.parent as ts.HeritageClause;
        const isBelow = token === ts.SyntaxKind.ExtendsKeyword;
        return isBelow && ts.isClassLike(below) && inClass(below, v);
      }
      if (ts.isTypeReferenceNode(p) && keys[0] === MADE) {
        // A framework that makes the object gives it to `ai: Ai`.
        const holder = ts.isUnionTypeNode(p.parent)
          ? p.parent.parent
          : p.parent;
        return isHolder(holder) && hold(holder, { ...v, keys: keys.slice(1) });
      }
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
        if (ts.isNewExpression(p) && keys[0] === MADE)
          return follow({ ...v, at: p, keys: keys.slice(1) });
        if (listed.has(p)) return !!out.calls.add(p);
        if (ASKS.test(nameOf(p.expression))) return false;
        // `local('id')` is a model; `agent.run('…')` may be the answer of one.
        return follow({ ...v, at: p }) || (!ts.isIdentifier(at) && lose(v, p));
      }
      if (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) {
        if (p.expression !== at) return lose(v, p);
        const key = ts.isPropertyAccessExpression(p)
          ? p.name.text
          : literalText(p.argumentExpression);
        const isOther = keys.length > 0 && key !== null && key !== keys[0];
        const inner = { ...v, at: p, keys: keys.slice(1), isPrivate: false };
        return !isOther && follow(inner);
      }
      if (
        ts.isShorthandPropertyAssignment(p) ||
        (ts.isPropertyAssignment(p) && p.initializer === at)
      ) {
        const key = keyOf(p.name);
        if (key === undefined) return lose(v, p);
        return inObject(p.parent, { ...v, keys: [key, ...keys] });
      }
      if (ts.isSpreadAssignment(p) && keys.length > 0)
        return inObject(p.parent, v);
      if (ts.isTemplateSpan(p)) return follow({ ...v, at: p.parent });
      if (isAssignment(p)) {
        if (p.left === at) return false;
        const isUsed = set(p.left, v);
        // `return (this.client ??= create())` gives it back too.
        return follow({ ...v, at: p }) || isUsed;
      }
      if (ts.isBinaryExpression(p) || ts.isConditionalExpression(p))
        return follow({ ...v, at: p });
      if (isHolder(p)) return hold(p, v);
      if (ts.isReturnStatement(p)) return giveBack(p, v);
      if (ts.isArrowFunction(p)) return follow({ ...v, at: p });
      if (ts.isExportAssignment(p))
        return elsewhere({ v, value: p.expression, names: ['default'] });
      return lose(v, p);
    }
    follow({ at: stringAt(sf, start), keys: [], isClient: false });
    return out;
  };
}
