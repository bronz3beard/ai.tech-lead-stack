/**
 * Who runs a function of the project, and what its parameters get there.
 * TypeScript AST only, pure.
 */
import ts from 'typescript';

import { importsOf, oncePer, unwrap } from './ast';
import { functionBehind, isFunction } from './callees';
import { nameOf, outerOf } from './checks';
import { importersOf, importGraph } from './import-graph';
import { optionAt } from './options';
import type { Sources } from './trace-client';
import { isName, writtenAt } from './variables';

/** They run a function once, or once for each item or event. */
export const RUNS_ONCE =
  /^(?:map|flatMap|forEach|filter|reduce|some|every|find|sort|from|then|finally|all|allSettled|race|get|post|put|patch|delete|head|options|use|route|on|once|addEventListener|addListener|subscribe|tool|dynamicTool|registerTool|registerPrompt|registerResource|setRequestHandler|action|command|describe|it|test|before(?:Each|All)?|after(?:Each|All)?|setTimeout|setImmediate|queueMicrotask|useCallback|useMemo|useEffect|startTransition|createServer|serve|listen|mutation|query|define[A-Z]\w*|create(?:Tool|Route|Handler|Action)\w*|waitUntil|limit|pMap|startActiveSpan|Promise)$/;

/** The name of a function: its own, or that of what holds it. */
export function namedAs(fn: ts.Node): ts.Node | undefined {
  if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name)
    return fn.name;
  const p = fn.parent;
  const isHeld =
    ts.isVariableDeclaration(p) ||
    ts.isPropertyDeclaration(p) ||
    ts.isPropertyAssignment(p);
  return isHeld && p.initializer === fn ? p.name : undefined;
}

/** How many places are read for one function. */
const MAX_USES = 200;

/** Every place of a file that names something: `run`, and `.run` for a part. */
export const placesIn = oncePer((sf: ts.SourceFile) => {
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
  importersOf(importGraph([...sources.values()], sources))
);

/** Where the code names a function, here and in the files that import it. */
export function usesOf(fn: ts.FunctionLikeDeclaration, sources: Sources) {
  const name = namedAs(fn);
  const sf = fn.getSourceFile();
  if (!name || !ts.isIdentifier(name)) return [];
  const others = importers(sources).get(sf.fileName) ?? [];
  const all = [sf, ...others.flatMap((f) => sources.get(f) ?? [])];
  const isPart =
    !ts.isFunctionDeclaration(fn) && !ts.isVariableDeclaration(name.parent);
  if (isPart)
    return all
      .flatMap((f) => placesIn(f).get(`.${name.text}`) ?? [])
      .slice(0, MAX_USES);
  const found = all.flatMap((f) => {
    const local = importsOf(f).flatMap((r) => [
      r.defaultName,
      ...r.named.filter((n) => n.imported === name.text).map((n) => n.local),
    ]);
    const names = new Set(f === sf ? [name.text] : local);
    return [...names]
      .flatMap((x) => (x && placesIn(f).get(x)) || [])
      .filter((x) => functionBehind(x, sources) === fn);
  });
  return found.slice(0, MAX_USES);
}

/** They run a function for each item of a list, or for what a promise gives. */
const FOR_EACH = /^(?:map|flatMap|forEach|filter|some|every|find|reduce|then)$/;
/** The same for a list that they get: `pMap(chunks, sum)`. */
const FOR_LIST = /^(?:p|async|parallel)?_?(?:map|each)/i;

/** The list, when `call` runs the function `given` for each item of it. */
function listOf(call: ts.CallExpression, given: ts.Node) {
  const f = unwrap(call.expression);
  if (ts.isPropertyAccessExpression(f) && FOR_EACH.test(f.name.text))
    return f.expression;
  return FOR_LIST.test(nameOf(f))
    ? call.arguments.find((a) => a !== given)
    : undefined;
}

/** What a list is made of: `docs.slice(0, 5)` holds the same texts as `docs`. */
function withoutSlice(e: ts.Expression): ts.Expression {
  const x = unwrap(e);
  return ts.isCallExpression(x) &&
    ts.isPropertyAccessExpression(x.expression) &&
    x.expression.name.text === 'slice'
    ? withoutSlice(x.expression.expression)
    : x;
}

/** The list whose items `id` stands for: in `for (const id of list)` and in
 * `list.map((id) => …)`. */
export function itemsBehind(id: ts.Identifier): ts.Expression | undefined {
  const at = writtenAt(id)?.parent;
  if (!at) return undefined;
  if (ts.isVariableDeclaration(at)) {
    const loop = at.parent.parent;
    return ts.isForOfStatement(loop)
      ? withoutSlice(loop.expression)
      : undefined;
  }
  const fn = ts.isParameter(at) ? at.parent : undefined;
  const by = fn && outerOf(fn).parent;
  const list = by && ts.isCallExpression(by) && listOf(by, outerOf(fn));
  return list ? withoutSlice(list) : undefined;
}

/** What a parameter gets at one place, and the call there. `null` stands for a
 * function that is not known, which may do anything first. */
export interface Argument {
  at: ts.CallExpression;
  e: ts.Expression | null;
}

/** What the parameter `id` gets wherever its function is run. */
export function argumentsFor(id: ts.Identifier, sources: Sources): Argument[] {
  const param = writtenAt(id)?.parent;
  if (!param || !ts.isParameter(param) || !isFunction(param.parent)) return [];
  const fn = param.parent;
  const index = fn.parameters.indexOf(param);
  return usesOf(fn, sources).flatMap((use): Argument[] => {
    const e = outerOf(use);
    const p = e.parent;
    if (!ts.isCallExpression(p)) return [];
    if (p.expression === e) {
      const given = p.arguments[index];
      if (!given) return [];
      return [{ at: p, e: optionAt(given, id.text) ?? given }];
    }
    const list = listOf(p, e);
    if (list) return [{ at: p, e: withoutSlice(list) }];
    return RUNS_ONCE.test(nameOf(p.expression)) ? [] : [{ at: p, e: null }];
  });
}
