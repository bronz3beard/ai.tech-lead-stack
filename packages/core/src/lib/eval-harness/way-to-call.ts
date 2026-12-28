/**
 * Whether a test or an eval surely runs something that leads to a call. It is
 * followed through the parts of the files that it uses: each variable, function
 * and class at the top of a file, and what that names. So a constant beside the
 * call is no way to it, nor is another method of its class: what is in a method
 * runs only when some code on the way asks for that name. Pure.
 */
import ts from 'typescript';

import { callsByLine, givenOut, lineOf, oncePer, unwrap } from './ast';
import { declaredAs } from './classify-provider';
import { callAt } from './detect-direct-calls';
import { reaches, resolveImport } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import {
  areAsked,
  type Around,
  joined,
  requestOf,
  type Route,
  routesAround,
} from './routes';
import {
  checkReader,
  givenIn,
  firstName,
  loadsModule,
  memberAsked,
  ofCode,
  partsOf,
  textOf,
  type Use,
  valueNamesIn,
} from './sure-uses';
import { skipsIn } from './skip-helpers';
import { ANY_REQUEST, type Mocks } from './test-mocks';
import { sdkOf } from './trace-client';
import { bodyWanted, isRefused } from './wanted-answers';
import { givesBefore, waysOut } from './ways-out';

/** A call, with its line and its name when they are known. */
export type Place = Pick<Touchpoint, 'file'> &
  Partial<Pick<Touchpoint, 'line' | 'callee'>>;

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
      for (const name of givenIn(e.name)) {
        const value =
          specifier === null
            ? d
            : ts.isBindingElement(e)
              ? { specifier, name: firstName(e) }
              : { specifier };
        names.set(name.text, { value, declared: declaredAs(name) });
        if (isExported) exported.set(name.text, value);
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
      const given = givenOut(st);
      if (!given) others.push(st);
      else if (given.name) exported.set(given.name, given.value);
      else exportWhole(given.value);
    }
  }
  for (const e of later) {
    const found = names.get(firstName(e));
    if (found) exported.set(e.name.text, found.value);
  }
  return { names, exported, givenOn, others };
});

/** The name by which code has to ask for a member of a class or an object before
 * what is in it runs: `say() { … }`, `say: async () => …`, `say: send`. */
function nameToAsk(n: ts.Node): string | null {
  if (ts.isShorthandPropertyAssignment(n)) return n.name.text;
  const isField = ts.isPropertyAssignment(n) || ts.isPropertyDeclaration(n);
  if (!isField && !ts.isMethodDeclaration(n) && !ts.isAccessor(n)) return null;
  const value = isField && n.initializer && unwrap(n.initializer);
  const isHeld =
    !isField ||
    (!!value &&
      (ts.isFunctionLike(value) ||
        ts.isIdentifier(value) ||
        ts.isPropertyAccessExpression(value) ||
        ts.isObjectLiteralExpression(value)));
  if (!isHeld || ts.isComputedPropertyName(n.name)) return null;
  return textOf(n.name) ?? n.name.getText();
}
/** The members of a part that `node` is in and that have to be asked for. A call
 * that gets an object may ask for each of its members. */
function membersAround(node: ts.Node, part: ts.Node): string[] {
  let out: string[] = [];
  for (let n = node; n !== part; n = n.parent) {
    const name = nameToAsk(n);
    if (name !== null) out.push(name);
    const { parent } = n;
    const isCall = ts.isCallExpression(parent) || ts.isNewExpression(parent);
    if (isCall && n !== parent.expression) out = [];
  }
  return out;
}

/** What a part names: parts of its own file and of others, members, and what it
 * asks an app for. */
interface Named {
  value:
    { part: ts.Node } | { use: Use } | { member: string } | { request: Route };
  /** The members around it. */
  within: string[];
  around: Around;
}
const namedIn = oncePer((part: ts.Node): Named[] => {
  const { names } = partsIn(part.getSourceFile());
  const out: Named[] = [];
  const add = (value: Named['value'], n: ts.Node) =>
    out.push({
      value,
      within: membersAround(n, part),
      around: routesAround(n, part),
    });
  /** `llm.ask`, for a whole module `llm`. */
  const addParts = (specifier: string, e: ts.Node) => {
    for (const { name } of partsOf(e)) add({ use: { specifier, name } }, e);
  };
  for (const id of valueNamesIn(part)) {
    const found = names.get(id.text);
    if (!found || declaredAs(id) !== found.declared) continue;
    const { value } = found;
    if (isPart(value)) add({ part: value }, id);
    else if (value.name === undefined) addParts(value.specifier, id);
    else add({ use: { specifier: value.specifier, name: value.name } }, id);
  }
  const visit = (n: ts.Node): void => {
    const specifier = loadsModule(n) ? textOf(n.arguments[0]) : null;
    if (specifier !== null) addParts(specifier, n);
    const member = memberAsked(n);
    if (member !== null) add({ member }, n);
    const request = ts.isCallExpression(n) ? requestOf(n) : null;
    if (request) add({ request }, n);
    ts.forEachChild(n, visit);
  };
  visit(part);
  return out;
});

/** Each part of a file → the other statements that name it, for they may give it
 * more to run: `app.post('/ask', …)`; not those that give it to an app. */
const statementsOn = oncePer((sf: ts.SourceFile) => {
  const out = new Map<ts.Node, ts.Statement[]>();
  for (const st of partsIn(sf).others)
    for (const { value, around } of namedIn(st))
      if ('part' in value && !around.isGiven)
        out.set(value.part, [...(out.get(value.part) ?? []), st]);
  return out;
});

/** A name that a file here exports. */
interface Target {
  file: string;
  name: string;
  key: string;
}
type Sources = ReadonlyMap<string, ts.SourceFile>;

/** What some code runs. */
interface Ways {
  /** The files that it loads, and the parts of files that it uses. */
  seen: ReadonlyMap<string | ts.Node, unknown>;
  /** Whether it runs what is in a part that it uses. */
  isAsked: (node: ts.Node, part: ts.Node) => boolean;
}
/** No real part of an app is below more paths. */
const MAX_BASES = 10;
/** For so many requests the answer that is waited for is read. */
const MAX_REQUESTS = 100;
/** Follows files, and parts of files, to all that they use. */
function followIn(
  sources: Sources,
  ofCheck: Pick<typeof ofCode, 'sureUses' | 'membersAsked' | 'requests'>
) {
  // Many tests go the same ways, so each is looked up once.
  const known = new WeakMap<Use, Target | null>();
  const targetOf = (from: string, wanted: Use): Target | null => {
    const before = known.get(wanted);
    if (before !== undefined) return before;
    const { specifier, name } = wanted;
    const file = resolveImport({ from, specifier, files: sources });
    const target = file ? { file, name, key: `${file} ${name}` } : null;
    known.set(wanted, target);
    return target;
  };
  return ({
    start,
    without = new Set(),
    isLoaded = true,
  }: {
    start: readonly (string | ts.Node)[];
    without?: ReadonlySet<string>;
    /** A file that is used also runs what it runs when it is loaded. */
    isLoaded?: boolean;
  }): Ways => {
    /** The paths that an app has each of them below. */
    const seen = new Map<string | ts.Node, Set<string | null>>();
    const todo: { next: string | ts.Node; base: string | null }[] = [];
    const see = (next: string | ts.Node, base: string | null = '') => {
      const bases = seen.get(next) ?? new Set();
      if (bases.has(base) || bases.size === MAX_BASES) return;
      seen.set(next, bases.add(base));
      todo.push({ next, base });
    };
    const done = new Set<string>();
    const use = (from: string, wanted: Use, base: string | null): void => {
      const target = targetOf(from, wanted);
      if (!target || without.has(target.file)) return;
      const { file, name } = target;
      const key = `${target.key} ${base}`;
      if (done.has(key)) return;
      done.add(key);
      see(file);
      if (name === '') return;
      const { exported, givenOn } = partsIn(sources.get(file)!);
      const own = exported.get(name) ?? exported.get(WHOLE);
      const found = name === '*' ? [...exported.values()] : own ? [own] : [];
      for (const value of found)
        if (isPart(value)) see(value, base);
        else use(file, { name: '*', ...value }, base);
      if (!own)
        for (const specifier of givenOn) use(file, { specifier, name }, base);
    };

    const asked = new Set<string>();
    const waiting = new Map<string, (() => void)[]>();
    /** Goes on once all these members are asked for. */
    const once = (members: readonly string[], goOn: () => void): void => {
      const missing = members.find((m) => !asked.has(m));
      if (missing === undefined) return goOn();
      const others = waiting.get(missing) ?? [];
      waiting.set(missing, [...others, () => once(members, goOn)]);
    };
    const ask = (member: string) => {
      if (asked.has(member)) return;
      asked.add(member);
      const ready = waiting.get(member) ?? [];
      waiting.delete(member);
      for (const goOn of ready) goOn();
    };

    /** With the answer that the check waits for. */
    const requests: (Route & { body?: string })[] = [];
    /** Whether code at a place of the app is asked for. The answer to a request
     * may be one that the app gives before it comes there. */
    const isAskedAt = ({ at, routes }: Around, base: string | null) => {
      const comesTo = (some: readonly Route[]) =>
        areAsked({ routes, base, requests: some });
      return (
        comesTo(requests) &&
        comesTo(requests.filter((r) => !r.body || !givesBefore(r.body, at)))
      );
    };
    const waitingRoutes = new Set<() => boolean>();
    /** Goes on below the path of `around` once its routes are asked for. */
    const onceAsked = (
      around: Around,
      base: string | null,
      goOn: (base: string | null) => void
    ) => {
      const tryIt = () => {
        const isReady = isAskedAt(around, base);
        if (isReady) goOn(joined(base, around.base));
        return isReady;
      };
      if (!tryIt()) waitingRoutes.add(tryIt);
    };
    const askFor = (request: (typeof requests)[number]) => {
      const keys = ['method', 'path', 'body'] as const;
      if (requests.some((r) => keys.every((k) => r[k] === request[k]))) return;
      requests.push(request);
      // What goes on may ask for more, and then tries the others itself.
      for (const tryIt of [...waitingRoutes])
        if (waitingRoutes.delete(tryIt) && !tryIt()) waitingRoutes.add(tryIt);
    };

    for (const next of start) see(next);
    // The list grows while it is read.
    for (const { next, base } of todo)
      if (typeof next === 'string') {
        const sf = sources.get(next)!;
        if (!isLoaded) continue;
        const code = next === start[0] ? ofCheck : ofCode;
        for (const used of code.sureUses(sf))
          if (used.around)
            onceAsked(used.around, '', (below) => use(next, used, below));
          else use(next, used, '');
        for (const member of code.membersAsked(sf)) ask(member);
        for (const { by, ...request } of code.requests(sf))
          if (!isRefused(by)) {
            const isOneOfMany = requests.length >= MAX_REQUESTS;
            const body = isOneOfMany ? undefined : bodyWanted(by);
            askFor({ ...request, body });
          }
      } else {
        const sf = next.getSourceFile();
        const take = ({ value }: Named, below: string | null) => {
          if ('part' in value) see(value.part, below);
          else if ('use' in value) use(sf.fileName, value.use, below);
          else if ('member' in value) ask(value.member);
          else askFor(value.request);
        };
        for (const named of namedIn(next))
          once(named.within, () =>
            onceAsked(named.around, base, (below) => take(named, below))
          );
        for (const st of statementsOn(sf).get(next) ?? []) see(st, base);
      }
    return {
      seen,
      isAsked: (node, part) =>
        membersAround(node, part).every((m) => asked.has(m)) &&
        [...(seen.get(part) ?? [])].some((base) =>
          isAskedAt(routesAround(node, part), base)
        ),
    };
  };
}

/** They make the call to a model, or are the model. */
const MODEL_PACKAGE = /^(?:ai|@ai-sdk\/.*)$/;
/** Whether mocks replace all requests, or a package that makes them. */
export const replacesModel = ({ packages = new Set() }: Mocks): boolean =>
  [...packages].some(
    (p) => p === ANY_REQUEST || MODEL_PACKAGE.test(p) || !!sdkOf(p)
  );

/** Whether a file surely runs something that leads to a call, by files that it
 * does not mock. For one that is not parsed an import is enough. */
export function surelyRuns({
  graph,
  sources,
  isIdle = () => false,
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  sources: Sources;
  /** Whether a loop or a call goes over a list with nothing in it. */
  isIdle?: (n: ts.Node) => boolean;
}) {
  const ofCheck = checkReader(isIdle, skipsIn(sources));
  const follow = followIn(sources, ofCheck);
  const comesAsFar = waysOut(sources);
  /** Whether the model behind the call may be another one: a mock replaces all
   * requests, a package that makes them, or something that the call names. */
  const isFaked = (call: ts.Node, mocks: Mocks): boolean => {
    if (replacesModel(mocks)) return true;
    const { some, packages = new Set() } = mocks;
    const { seen } = follow({ start: [call], isLoaded: false });
    return [...seen.keys()].some((used) =>
      typeof used === 'string'
        ? some.has(used)
        : namedIn(used).some(
            ({ value }) => 'use' in value && packages.has(value.use.specifier)
          )
    );
  };
  return ({
    from,
    mocks,
    isMeasured = false,
    isFollowed = true,
  }: {
    from: string;
    mocks?: Mocks;
    /** It has to reach the real model, as an eval does. */
    isMeasured?: boolean;
    /** What it gives has to come as far as the call. */
    isFollowed?: boolean;
  }): ((to: Place) => boolean) => {
    const without = mocks?.some;
    const isRead = sources.has(from);
    const { seen, isAsked } = follow({ start: isRead ? [from] : [], without });
    const parts = new Map<string, ts.Node[]>();
    for (const part of seen.keys()) {
      if (typeof part === 'string') continue;
      const { fileName } = part.getSourceFile();
      const before = parts.get(fileName);
      if (before) before.push(part);
      else parts.set(fileName, [part]);
    }
    const isUsed = (n: ts.Node): boolean => {
      let part = n;
      while (part.parent && !seen.has(part)) part = part.parent;
      return seen.has(part) && isAsked(n, part);
    };
    const files = new Set(
      [...seen.keys()].filter((n) => typeof n === 'string')
    );
    const isPassed = comesAsFar({
      check: from,
      files,
      isRun: ofCheck.isRun,
      isUsed,
    });
    return ({ file, line, callee }) => {
      // The file itself is what checks, not what is checked.
      if (file === from) return false;
      const sf = sources.get(file);
      if (!isRead || !sf || line === undefined)
        return reaches({ graph, from, to: file, without });
      const calls = (callsByLine(sf).get(line) ?? []).map((c) => c.node);
      const own = callee && callAt(sf, { line, callee });
      const lineAt = (position: number) =>
        sf.getLineAndCharacterOfPosition(position).line + 1;
      const isRunIn = (part: ts.Node) =>
        calls.length === 0 ||
        calls.some(
          (c) => part.pos <= c.pos && c.end <= part.end && isAsked(c, part)
        );
      // It runs when its file is loaded, or in a part that is used.
      const isReached =
        (seen.has(file) && calls.some(ofCode.isRun)) ||
        (parts.get(file) ?? []).some(
          (part) =>
            lineOf(sf, part) <= line &&
            line <= lineAt(part.end) &&
            isRunIn(part)
        );
      return (
        isReached &&
        (calls.length === 0 ||
          !isFollowed ||
          (own ? [own] : calls).some(isPassed)) &&
        !(isMeasured && mocks && calls.some((c) => isFaked(c, mocks)))
      );
    };
  };
}
