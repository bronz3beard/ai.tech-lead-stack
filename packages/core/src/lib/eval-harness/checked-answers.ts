/**
 * Programs and tests that ask the model and look at what it says, whatever
 * their name is: each may be an eval. Only code that runs when its file is
 * started counts. Syntax only, no file access.
 */
import ts from 'typescript';

import { COMPARES, comesTo } from './answer-ends';
import { callsOf, importsOf, requiresOf } from './ast';
import { nameOf } from './checks';
import { ownValues } from './own-questions';
import { chainOf, isAround, loadsModule, mayRun, partsOf } from './sure-uses';
import { namesOf } from './test-files';
import { importBehind, type Sources } from './trace-client';
import { isAssignment } from './variables';

interface Askers {
  sources: Sources;
  /** The names with which a file asks. */
  asksIn: (sf: ts.SourceFile) => ts.Node[];
}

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

/** Whether the code says itself what it asks: a text, a list of cases, a file. A
 * program that is asked by somebody else is a part of the product. */
const isOwnQuestion = (
  { arguments: args }: ts.CallExpression,
  sources: Sources
) => args.length > 0 && args.every(ownValues(sources));

const FAILS = /^(?:throw\b|process\.exit(?:\((?!0?\))|Code\s*=))/;
/** `if (!answer) { console.error('none'); process.exit(1); }` */
const mayFail = (p: ts.Node) =>
  ts.isIfStatement(p) &&
  [p.thenStatement, p.elseStatement].some((s) =>
    (s && ts.isBlock(s) ? s.statements : [s]).some(
      (one) => one && FAILS.test(one.getText())
    )
  );
/** `answer.includes('May')`, `/May/.test(answer)`, `answer === 'May'` */
function isComparison(p: ts.Node, e: ts.Node): boolean {
  if (ts.isCallExpression(p)) {
    const name = nameOf(p.expression);
    return p.expression === e
      ? COMPARES.test(name) && p.arguments.length > 0
      : /^(?:test|exec)$/.test(name);
  }
  if (!ts.isBinaryExpression(p)) return false;
  const other = p.left === e ? p.right : p.left;
  return (
    /^[!=]==?$/.test(p.operatorToken.getText()) &&
    !/^(?:null|undefined|true|false|\d+|''|"")$/.test(other.getText())
  );
}

/** They only judge answers: a product has no use for them. */
const JUDGES =
  /^(?:autoevals|openevals|agentevals|evalite|vitest-evals|promptfoo|@mastra\/evals|langsmith\/(?:evaluation|vitest|jest))(?:\/|$)/;

/** `Eval('ask', { data, task, scores })`, `dataset.runExperiment(…)`: a part of a
 * package that has other uses too. */
const RUNS_EVAL = /^(?:Eval|runExperiment)$/;
const hasJudge = (sf: ts.SourceFile) =>
  importsOf(sf).some((i) => JUDGES.test(i.specifier)) ||
  callsOf(sf).some((c) => RUNS_EVAL.test(c.callee));

/** Whether a file, when it is started, asks the model and looks at the answer:
 * it asserts something of it or has a package that judges, or it compares or
 * needs it after a question of its own. */
export function looksAtAnswer(
  sf: ts.SourceFile,
  { sources, asksIn }: Askers
): boolean {
  const askers = asksIn(sf);
  if (askers.length > 0 && hasJudge(sf)) return true;
  const starts = askers.flatMap(callsWith).filter(mayRun.isRun);
  if (comesTo({ starts, sources, isEnd: isAssertion })) return true;
  let isNeeded = false;
  let isUsed = false;
  const isCompared = comesTo({
    starts: starts.filter((call) => isOwnQuestion(call, sources)),
    sources,
    isEnd: (p, e) => {
      if (isComparison(p, e)) return true;
      isNeeded ||= mayFail(p);
      isUsed ||= ts.isCallExpression(p) && p.expression !== e;
      return false;
    },
  });
  // One that only needs an answer, and gives it to something else, makes it.
  return isCompared || (isNeeded && !isUsed);
}

/** The runners, their assertions, and what of Node starts no server. */
const PLAIN_PACKAGE =
  /^(?:vitest|@jest\/globals|bun:test|chai|node:(?!https?$|net$).*|assert(?:\/strict)?|fs(?:\/promises)?|path|url)$/;
/** `vi.stubEnv(…)`, `jest.fn()`, `mock.fn()`: they may replace something. */
const REPLACES = /^(?:vi|vitest|jest|mock|sinon)$/;

/** Whether a test puts nothing in the place of the model: it has only plain
 * packages, sets nothing outside, and hands only written data to the code that it
 * tests. */
function replacesNothing(sf: ts.SourceFile, sources: Sources): boolean {
  const isOwn = (specifier: string) => /^[.@~#]/.test(specifier);
  const modules = [...importsOf(sf).map((i) => i.specifier), ...requiresOf(sf)];
  const isPlain = (n: ts.Node): boolean => {
    if (isAssignment(n) && !ts.isIdentifier(n.left)) return false;
    if (ts.isCallExpression(n)) {
      const [first, ...names] = namesOf(n.expression).map((x) => x.text);
      if (REPLACES.test(first ?? '') && names.at(-1) !== 'setTimeout')
        return false;
      const from = importBehind(sf, n.expression)?.ref.specifier;
      if (from && isOwn(from) && n.arguments.length > 0)
        if (!isOwnQuestion(n, sources)) return false;
    }
    return !ts.isNewExpression(n) && !ts.forEachChild(n, (c) => !isPlain(c));
  };
  return modules.every((m) => isOwn(m) || PLAIN_PACKAGE.test(m)) && isPlain(sf);
}

/** Whether a test asks the model itself and asserts something of the answer. */
export const asksForReal = (sf: ts.SourceFile, { sources, asksIn }: Askers) =>
  comesTo({
    starts: asksIn(sf).flatMap(callsWith).filter(mayRun.isRun),
    sources,
    isEnd: isAssertion,
  }) && replacesNothing(sf, sources);
