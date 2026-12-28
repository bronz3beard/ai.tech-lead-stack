/**
 * Programs and tests that ask the model and look at what it says, whatever
 * their name is: each may be an eval. Only an answer that comes to an assertion
 * counts, in code that runs when its file is started. Syntax only, no file
 * access.
 */
import ts from 'typescript';

import { comesTo } from './answer-ends';
import { chainOf, isAround, loadsModule, mayRun, partsOf } from './sure-uses';
import { namesOf } from './test-files';
import { importBehind, type Sources } from './trace-client';

const ASSERTS = /^(?:expect|assert)/;
const ASSERT_PACKAGE = /^(?:(?:node:)?assert(?:\/strict)?|chai)$/;

/** `expect(…)`, `assert.ok(…)`, `strictEqual(…)`; not one that waits for the
 * call to fail. */
function isAssertion(p: ts.Node): boolean {
  if (!ts.isCallExpression(p)) return false;
  const from = importBehind(p.getSourceFile(), p.expression)?.ref.specifier;
  const names = namesOf(chainOf(p)).map((n) => n.text);
  return (
    (names.some((n) => ASSERTS.test(n)) || ASSERT_PACKAGE.test(from ?? '')) &&
    !names.some((n) => /reject|throw/i.test(n))
  );
}

/** The calls that are made with a name, or with a part of a module: `ask('x')`,
 * `llm.ask('x')`. */
function callsWith(asker: ts.Node): ts.CallExpression[] {
  const uses = loadsModule(asker) ? partsOf(asker).map((p) => p.node) : [asker];
  return uses.flatMap((use) => {
    let e = use;
    while (ts.isPropertyAccessExpression(e.parent) || isAround(e.parent))
      e = e.parent;
    const { parent } = e;
    return ts.isCallExpression(parent) && parent.expression === e
      ? [parent]
      : [];
  });
}

/** Whether a file, when it is started, asks the model and asserts something of
 * the answer. `asksIn` gives the names with which it asks. */
export const assertsAnswer = (
  sf: ts.SourceFile,
  {
    sources,
    asksIn,
  }: { sources: Sources; asksIn: (sf: ts.SourceFile) => ts.Node[] }
) =>
  comesTo({
    starts: asksIn(sf).flatMap(callsWith).filter(mayRun.isRun),
    sources,
    isEnd: isAssertion,
  });
