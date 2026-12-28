/**
 * Whether a test hands its own context to a function that may skip it:
 * `needsKey(ctx)` with `if (!key) ctx.skip()` in it. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer } from './ast';
import { functionBehind } from './callees';
import { isSkip, isTestName, namesOf } from './test-files';
import type { Sources } from './trace-client';
import { writtenAt } from './variables';

/** The parameters with which code may skip a test; `test` for the name of the
 * runner itself (`test.skip(!key, 'no key')`). */
type Skips = ReadonlySet<ts.Node | 'test'>;
/** A context goes through no more functions than that. */
const MAX_DEPTH = 10;

const paramOf = (e: ts.Node | undefined) => {
  const at = e && ts.isIdentifier(e) ? writtenAt(e)?.parent : undefined;
  return at && ts.isParameter(at) ? at : undefined;
};
/** What runs before the tests of its file or its group. */
const isHook = (s: ts.Node) =>
  /^(?:\w+\.)?before(?:Each|All)?\(/.test(s.getText().slice(0, 100));

export function skipsIn(sources: Sources) {
  /** The functions that are being read: none is read again in itself. */
  const open = new Set<ts.Node>();
  const skipsOf = oncePer((root: ts.Node): Skips => {
    const out = new Set<ts.Node | 'test'>();
    const isAll = ts.isFunctionLike(root) || isHook(root);
    const todo: ts.Node[] = [root];
    for (let n = todo.pop(); n; n = todo.pop()) {
      if (ts.isCallExpression(n)) addOf(n, out);
      ts.forEachChild(n, (c) => {
        if (isAll || !ts.isFunctionLike(c)) todo.push(c);
      });
    }
    return out;
  });
  function addOf(call: ts.CallExpression, out: Set<ts.Node | 'test'>) {
    if (isSkip(call)) {
      const [first] = namesOf(call.expression);
      const by = paramOf(first) ?? (isTestName(first?.text) ? 'test' : null);
      if (by) out.add(by);
      return;
    }
    if (open.size > MAX_DEPTH) return;
    const fn = functionBehind(call.expression, sources);
    if (!fn || open.has(fn)) return;
    open.add(fn);
    for (const by of skipsOf(fn)) {
      const at = fn.parameters.findIndex((p) => p === by);
      const given = by === 'test' ? by : paramOf(call.arguments[at]);
      if (given) out.add(given);
    }
    open.delete(fn);
  }
  return (statement: ts.Statement): boolean =>
    !ts.isFunctionDeclaration(statement) && skipsOf(statement).size > 0;
}
