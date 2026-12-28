/**
 * What may run a model call again when it failed, beside a known retry around
 * it: a function that is given away, that calls itself, or that is called a
 * second time. Only a call for which every step is known to run it once has
 * surely no second try. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { importsOf, objectKeys, oncePer } from './ast';
import { functionBehind, isFunction } from './callees';
import { nameOf } from './checks';
import { isSureRetry, reachesRetry } from './sure-retries';
import { importersOf, importGraph } from './import-graph';
import { RETRY_WRAPPERS } from './result-uses';
import type { Sources } from './trace-client';
import { isName } from './variables';

export interface Again {
  form: string;
  at: ts.Node;
  /** A known retry gets the function. */
  isSure: boolean;
}

const AGAIN = /retr(?:y|ies)|back_?off|attempt/i;
/** They run a function once, or once for each item or event. */
const ONCE =
  /^(?:map|flatMap|forEach|filter|reduce|some|every|find|sort|from|then|finally|all|allSettled|race|get|post|put|patch|delete|head|options|use|route|on|once|addEventListener|addListener|subscribe|tool|dynamicTool|registerTool|registerPrompt|registerResource|setRequestHandler|action|command|describe|it|test|before(?:Each|All)?|after(?:Each|All)?|setTimeout|setImmediate|queueMicrotask|useCallback|useMemo|useEffect|startTransition|createServer|serve|listen|mutation|query|define[A-Z]\w*|create(?:Tool|Route|Handler|Action)\w*|waitUntil|limit|pMap|startActiveSpan|Promise)$/;

const textOf = (n: ts.Node) => n.getText().slice(0, 200);

/** Whether a known retry gets `given`, and surely runs it again when it
 * failed. */
export function wrapperOf(
  call: ts.CallExpression,
  given: ts.Node,
  sources: Sources
): Again | null {
  const form = nameOf(call.expression);
  return RETRY_WRAPPERS.has(form)
    ? { form, at: call, isSure: isSureRetry({ call, given, sources }) }
    : null;
}

/** What is called in a part of the code, by the text of its name. */
const calledIn = oncePer((root: ts.Node) => {
  const out = new Set<string>();
  const todo = [root];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (ts.isCallExpression(n)) out.add(textOf(n.expression));
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return out;
});

/** Where a loop is left when a function says so (`if (isValid(text)) return`),
 * and where it is left at all. */
const exitsOf = oncePer((loop: ts.IterationStatement) => {
  const out = { asked: 0, any: 0 };
  const todo: { n: ts.Node; isAsked: boolean }[] = [
    { n: loop.statement, isAsked: false },
  ];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const { n, isAsked } = next;
    if (ts.isFunctionLike(n)) continue;
    if (ts.isReturnStatement(n) || ts.isBreakStatement(n)) {
      out.any = Math.max(out.any, n.end);
      if (isAsked) out.asked = Math.max(out.asked, n.end);
    }
    const asks = ts.isIfStatement(n) && calledIn(n.expression).size > 0;
    ts.forEachChild(
      n,
      (c) => void todo.push({ n: c, isAsked: isAsked || asks })
    );
  }
  return out;
});

/** `for (const x of all)`, `for (let i = 0; i < all.length; i++)`. */
const isOverData = (loop: ts.IterationStatement) =>
  ts.isForOfStatement(loop) ||
  ts.isForInStatement(loop) ||
  (ts.isForStatement(loop) &&
    /\.(?:length|size)$/.test(loop.condition?.getText() ?? ''));

/** Whether a loop may run a call again because it failed. */
function mayRepeat({
  loop,
  call,
  isCaught,
}: {
  loop: ts.IterationStatement;
  call: ts.Node;
  isCaught: boolean;
}): boolean {
  const exits = exitsOf(loop);
  if (isOverData(loop)) return isCaught && exits.any >= call.end;
  const head = loop.getText().slice(0, loop.statement.pos - loop.getStart());
  return isCaught || exits.asked > call.end || AGAIN.test(head);
}

/** The name of a function: its own, or that of what holds it. */
function namedAs(fn: ts.Node): ts.Node | undefined {
  if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name)
    return fn.name;
  const p = fn.parent;
  const isHeld =
    ts.isVariableDeclaration(p) ||
    ts.isPropertyDeclaration(p) ||
    ts.isPropertyAssignment(p);
  return isHeld && p.initializer === fn ? p.name : undefined;
}

/** `@Retry({ attempts: 3 })`, `class RetryingClient`. */
const saysAgain = (n: ts.Node) =>
  (ts.canHaveDecorators(n) &&
    ts.getDecorators(n)?.some((d) => AGAIN.test(textOf(d)))) ||
  (ts.isClassLike(n) && AGAIN.test(n.name?.text ?? ''));

/** Every place of a file that names something: `run`, and `.run` for a part. */
const placesIn = oncePer((sf: ts.SourceFile) => {
  const out = new Map<string, ts.Expression[]>();
  const add = (key: string, e: ts.Expression) => {
    const known = out.get(key);
    if (known) known.push(e);
    else out.set(key, [e]);
  };
  const todo: ts.Node[] = [sf];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (ts.isPropertyAccessExpression(n)) add(`.${n.name.text}`, n);
    else if (ts.isIdentifier(n) && !isName(n)) add(n.text, n);
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return out;
});

const importers = oncePer((sources: Sources) =>
  importersOf(importGraph([...sources.values()]))
);

/** Where the code names a function, here and in the files that import it. */
function usesOf(fn: ts.FunctionLikeDeclaration, sources: Sources) {
  const name = namedAs(fn);
  const sf = fn.getSourceFile();
  if (!name || !ts.isIdentifier(name)) return [];
  const others = importers(sources).get(sf.fileName) ?? [];
  const all = [sf, ...others.flatMap((f) => sources.get(f) ?? [])];
  const isPart =
    !ts.isFunctionDeclaration(fn) && !ts.isVariableDeclaration(name.parent);
  if (isPart) return all.flatMap((f) => placesIn(f).get(`.${name.text}`) ?? []);
  return all.flatMap((f) => {
    const local = importsOf(f).flatMap((r) => [
      r.defaultName,
      ...r.named.filter((n) => n.imported === name.text).map((n) => n.local),
    ]);
    const names = new Set(f === sf ? [name.text] : local);
    return [...names]
      .flatMap((x) => (x && placesIn(f).get(x)) || [])
      .filter((x) => functionBehind(x, sources) === fn);
  });
}

/** How far a function is followed to the ones that call it. */
const MAX_LEVELS = 3;
/** How many places are read for one function. */
const MAX_USES = 200;

const isInside = (n: ts.Node, fn: ts.Node) =>
  n.getSourceFile() === fn.getSourceFile() &&
  n.pos >= fn.pos &&
  n.end <= fn.end;

interface Place {
  sources: Sources;
  levels: number;
}

/** What gets `e`, a function or something with one in it. */
function givenTo(e: ts.Node, place: Place): Again | null {
  let n = e;
  while (
    ts.isParenthesizedExpression(n.parent) ||
    ts.isAsExpression(n.parent) ||
    ts.isSatisfiesExpression(n.parent) ||
    ts.isPropertyAssignment(n.parent) ||
    ts.isShorthandPropertyAssignment(n.parent) ||
    ts.isObjectLiteralExpression(n.parent) ||
    ts.isArrayLiteralExpression(n.parent) ||
    ts.isConditionalExpression(n.parent)
  )
    n = n.parent;
  const p = n.parent;
  if (!(ts.isCallExpression(p) || ts.isNewExpression(p)) || p.expression === n)
    return null;
  const known =
    ts.isCallExpression(p) && n === e && wrapperOf(p, e, place.sources);
  if (known) return known;
  const form = nameOf(p.expression) || 'a function';
  const says =
    AGAIN.test(form) ||
    p.arguments?.some((a) => objectKeys(a).some((k) => AGAIN.test(k)));
  if (says || !ONCE.test(form)) return { form, at: p, isSure: false };
  return around(p, place);
}

/** By function, and by how far it was followed. */
const known = oncePer(
  (_: Sources) => new Map<ts.Node, Map<number, Again | null>>()
);
/** What may run a function again; read once, for many calls may lead to it. */
function aroundFunction(
  fn: ts.FunctionLikeDeclaration,
  place: Place
): Again | null {
  const all = known(place.sources);
  const levels = all.get(fn) ?? new Map<number, Again | null>();
  all.set(fn, levels);
  const found = levels.get(place.levels);
  if (found !== undefined) return found;
  const again = readFunction(fn, place);
  levels.set(place.levels, again);
  return again;
}

function readFunction(
  fn: ts.FunctionLikeDeclaration,
  place: Place
): Again | null {
  const name = namedAs(fn);
  const says = [fn, fn.parent].some(saysAgain);
  if (says || AGAIN.test(name ? textOf(name) : ''))
    return { form: name ? textOf(name) : 'a decorator', at: fn, isSure: false };
  const given = givenTo(fn, place);
  if (given || !name || place.levels === 0) return given;
  const uses = usesOf(fn, place.sources);
  const next = { ...place, levels: place.levels - 1 };
  const all = uses.slice(0, MAX_USES).map((use): Again | null => {
    let e: ts.Node = use;
    // `this.run.bind(this)`
    if (
      ts.isPropertyAccessExpression(e.parent) &&
      e.parent.name.text === 'bind'
    )
      e = e.parent.parent;
    const p = e.parent;
    if (!ts.isCallExpression(p) || p.expression !== e) return givenTo(e, next);
    const isOwn = isInside(p, fn);
    return isOwn ? { form: textOf(e), at: p, isSure: false } : around(p, next);
  });
  const found = all.find(Boolean) ?? null;
  return found && { ...found, isSure: all.every((a) => a?.isSure) };
}

/** What may run `call` again, up to the function around it and from there on. */
function around(call: ts.Node, place: Place): Again | null {
  const callee = ts.isCallExpression(call) ? textOf(call.expression) : '';
  let isCaught = false;
  for (let n = call; n.parent; n = n.parent) {
    const p = n.parent;
    const again = (form: string): Again => ({ form, at: p, isSure: false });
    if (isFunction(n)) {
      const by = aroundFunction(n, place);
      const isLost =
        by?.isSure && !reachesRetry({ call, fn: n, sources: place.sources });
      return isLost ? { ...by, isSure: false } : by;
    }
    if (ts.isTryStatement(p) && p.tryBlock === n && p.catchClause) {
      isCaught = true;
      if (calledIn(p.catchClause).has(callee)) return again('catch');
    }
    if (ts.isCatchClause(p) && calledIn(p.parent.tryBlock).has(callee))
      return again('catch');
    if (
      ts.isIterationStatement(p, false) &&
      mayRepeat({ loop: p, call, isCaught })
    )
      return again('a loop');
    if (!ts.isCallExpression(p)) continue;
    const f = p.expression;
    if (f !== n && AGAIN.test(nameOf(f))) return again(nameOf(f));
    if (!ts.isPropertyAccessExpression(f) || f.name.text !== 'catch') continue;
    if (f === n) {
      isCaught = true;
      const handler = p.arguments[0];
      if (handler && isSecond(handler, callee, place.sources))
        return again('catch');
    }
  }
  return null;
}

/** Whether what a `.catch(…)` gets may run `callee` again. */
function isSecond(handler: ts.Expression, callee: string, sources: Sources) {
  const own = functionBehind(handler, sources);
  if (textOf(handler) === callee) return true;
  if (own) return calledIn(own).has(callee);
  return !/^(?:next|reject|console\.\w+)$/.test(textOf(handler));
}

/** What may run a model call again, when no known retry stands around it. */
export const secondTry = (
  call: ts.CallExpression,
  sources: Sources
): Again | null => around(call, { sources, levels: MAX_LEVELS });
