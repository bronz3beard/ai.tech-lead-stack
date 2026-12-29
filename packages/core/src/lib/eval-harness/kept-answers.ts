/**
 * What keeps an answer in a member of its own: `c.got = await ask(c.q)`. The
 * object has other members too, and the list that it stands in is read later:
 * `cases.filter((c) => !c.got)`. Syntax only, no file access.
 */
import ts from 'typescript';

import { unwrap } from './ast';
import { isFunction } from './callees';
import { memberAsked, usesInFile } from './sure-uses';
import { isAssignment, readsOf, writtenAt } from './variables';

/** `answers` for `answers.all[0]` and `(answers[level] ??= [])`. */
export function rootOf(e: ts.Expression): ts.Identifier | null {
  let x = unwrap(e);
  for (;;)
    if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x))
      x = unwrap(x.expression);
    else if (ts.isBinaryExpression(x) && isAssignment(x)) x = unwrap(x.left);
    else break;
  return ts.isIdentifier(x) ? x : null;
}
/** Where the thing is read that gets `e` under a key that is no name:
 * `byId[c.id] = e`, `(byLevel[c.level] ??= []).push(e)`. */
export function tableOf(p: ts.Node, e: ts.Node): readonly ts.Node[] {
  let to: ts.Expression | null = null;
  if (isAssignment(p) && p.right === e) to = p.left;
  else if (
    ts.isCallExpression(p) &&
    p.expression !== e &&
    ts.isPropertyAccessExpression(p.expression) &&
    ADDS.test(p.expression.name.text)
  )
    to = unwrap(p.expression.expression);
  if (to && isAssignment(to)) to = to.left;
  const isKeyed = to && ts.isElementAccessExpression(to);
  const root = isKeyed && memberAsked(to!) === null ? rootOf(to!) : null;
  return root ? readsOf(root) : [];
}
/** `data` for `data.cases.slice(1)`, `[...data.cases]` and
 * `Object.values(data.cases)`; `ways` gets the members on the way: `cases`. */
function rootIn(
  e: ts.Expression | undefined,
  ways: Set<string>
): ts.Identifier | null {
  let x = e && unwrap(e);
  while (x && !ts.isIdentifier(x)) {
    if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x)) {
      ways.add(memberAsked(x) ?? '');
      x = unwrap(x.expression);
    } else if (ts.isCallExpression(x)) {
      const isGlobal = /^(?:Object|Array)\.\w+$/.test(x.expression.getText());
      x = isGlobal ? x.arguments[0] : unwrap(x.expression);
    } else if (ts.isArrayLiteralExpression(x) && x.elements.length === 1)
      x = x.elements[0];
    else if (ts.isSpreadElement(x)) x = unwrap(x.expression);
    else return null;
  }
  return x ?? null;
}
/** What is changed when the value `e` becomes a member of it, or a part of one:
 * `c` of `c.got = e`, `Object.assign(c, { got: e })` and `c.got.push(e)`. */
function keeperOf(p: ts.Node, e: ts.Node) {
  const inMember = (x: ts.Node) =>
    (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x)) &&
    memberAsked(x) !== null
      ? { of: x.expression, name: memberAsked(x)! }
      : null;
  if (isAssignment(p)) return p.right === e ? inMember(p.left) : null;
  if (!ts.isCallExpression(p) || p.expression === e) return null;
  const { expression: callee, arguments: args } = p;
  if (callee.getText() === 'Object.assign' && args[0] !== e)
    return { of: args[0], name: null };
  return ts.isPropertyAccessExpression(callee) && ADDS.test(callee.name.text)
    ? inMember(callee.expression)
    : null;
}

/** Methods that put a value in a list or a map. */
export const ADDS = /^(?:push|unshift|add|set|append)$/;
/** Methods of a list that give some of it. */
const TAKES = /^(?:at|find|findLast|shift|pop|slice|filter|sort|reverse|get)$/;
/** The name of a function: also of `const run = (c) => …`. */
const nameOf = (f: ts.Node): ts.Identifier | undefined => {
  const named = ts.isVariableDeclaration(f.parent) ? f.parent : f;
  const { name } = named as ts.NamedDeclaration;
  return name && ts.isIdentifier(name) ? name : undefined;
};
/** What gives a name its value, for the variable of a loop and a parameter;
 * null when no call of the function is seen. */
export function givenBy(
  id: ts.Identifier,
  ways = new Set<string>()
): (ts.Identifier | null)[] | null {
  const d = writtenAt(id)?.parent;
  if (d && ts.isVariableDeclaration(d)) {
    const loop = d.parent.parent;
    if (ts.isForOfStatement(loop)) return [rootIn(loop.expression, ways)];
    const from = d.initializer && unwrap(d.initializer);
    // `const c = cases[i]`, `const c = queue.shift()`
    const isTaken =
      from &&
      (ts.isCallExpression(from)
        ? ts.isPropertyAccessExpression(from.expression) &&
          TAKES.test(from.expression.name.text)
        : !ts.isArrayLiteralExpression(from));
    return isTaken ? [rootIn(from, ways)] : [];
  }
  if (!d || !ts.isParameter(d) || !isFunction(d.parent)) return [];
  const f = d.parent;
  const at = f.parameters.indexOf(d);
  const name = nameOf(f);
  const places = [f, ...(name ? usesInFile(name) : [])];
  const given = places.flatMap((use) => {
    const call = use.parent;
    if (!ts.isCallExpression(call)) return [];
    const { expression: callee, arguments: args } = call;
    // `run(c)`
    if (callee === use) return [rootIn(args[at], ways)];
    // `cases.map(run)`, `pMap(cases, run)`, `it.each(cases)('…', run)`
    const from = ts.isCallExpression(callee) ? callee.arguments : args;
    const list = ts.isPropertyAccessExpression(callee) ? [callee] : [];
    return [...list, ...from.filter((a) => a !== use)].map((x) =>
      rootIn(x, ways)
    );
  });
  return given.length > 0 ? given : null;
}
/** Where the things are read that keep the answer `e` in a member when `p` puts
 * it there, with its name, and with the members on the way to it; null when `p` does not, or it is
 * not known what else holds the object. */
export function keepersOf(p: ts.Node, e: ts.Node) {
  const ways = new Set<string>();
  const keeper = keeperOf(p, e);
  const first = rootIn(keeper?.of, ways);
  if (!keeper || !first) return null;
  const reads = new Set<ts.Node>();
  const todo = [first];
  const seen = new Set<unknown>();
  for (const one of todo) {
    const own = readsOf(one);
    const uses = own.length > 0 ? own : usesInFile(one);
    if (seen.has(uses[0])) continue;
    seen.add(uses[0]);
    for (const use of uses) reads.add(use);
    const from = givenBy(one, ways);
    if (!from) return null;
    for (const root of from) if (root) todo.push(root);
  }
  return { name: keeper.name, reads, ways };
}
