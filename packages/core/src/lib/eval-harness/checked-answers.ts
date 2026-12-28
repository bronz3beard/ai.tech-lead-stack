/**
 * Programs and tests that ask the model and look at what it says, whatever
 * their name is: each may be an eval. Only code that runs when its file is
 * started counts. Syntax only, no file access.
 */
import ts from 'typescript';

import { COMPARES, comesTo } from './answer-ends';
import { importsOf, requiresOf, unwrap } from './ast';
import { itemsBehind } from './callers';
import { nameOf } from './checks';
import { bindingOf } from './classify-provider';
import { chainOf, isAround, loadsModule, mayRun, partsOf } from './sure-uses';
import { namesOf } from './test-files';
import { importBehind, importOf, type Sources } from './trace-client';
import { isAssignment } from './variables';
import { writtenValues } from './written-values';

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

/** What a person or another program gives to a program. */
const GIVEN = /\b(?:process|Deno|Bun|stdin)\b/;
/** Whether a value comes out of a file with a name that is written in the code:
 * `JSON.parse(readFileSync('cases.json', 'utf8'))`, a case of an imported list. */
function isOfFile(e: ts.Expression, steps = 8): boolean {
  let x = unwrap(e);
  while (ts.isPropertyAccessExpression(x)) x = unwrap(x.expression);
  if (steps === 0) return false;
  if (ts.isIdentifier(x)) {
    const from = itemsBehind(x) ?? bindingOf(x);
    const specifier = importOf(x.getSourceFile(), x.text)?.ref.specifier;
    return from ? isOfFile(from, steps - 1) : /\.json$/.test(specifier ?? '');
  }
  if (!ts.isCallExpression(x)) return false;
  const { expression: callee, arguments: args } = x;
  const place = args[0]?.getText() ?? '';
  if (/^readFile(?:Sync)?$/.test(nameOf(callee)))
    return /['"`]/.test(place) && !GIVEN.test(place);
  const on = ts.isPropertyAccessExpression(callee) ? [callee.expression] : [];
  return [...on, ...args.slice(0, 1)].some((a) => isOfFile(a, steps - 1));
}

/** Whether the code says itself what it asks: a text, a list of cases, a file. A
 * program that is asked by somebody else is a part of the product. */
function isOwnQuestion(call: ts.CallExpression, sources: Sources): boolean {
  const { valuesOf } = writtenValues(sources);
  const isWritten = (e: ts.Expression): boolean =>
    /^(?:[\d.]+|true|false)$/.test(e.getText()) ||
    (ts.isTemplateExpression(e) &&
      e.templateSpans.every((s) => isWritten(s.expression))) ||
    isOfFile(e) ||
    valuesOf(e).every((v) => {
      if (v === null || typeof v === 'string') return v !== null;
      return ts.isArrayLiteralExpression(v)
        ? v.elements.every(isWritten)
        : v.properties.every(
            (p) => ts.isPropertyAssignment(p) && isWritten(p.initializer)
          );
    });
  return call.arguments.length > 0 && call.arguments.every(isWritten);
}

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

/** Whether a file, when it is started, asks the model and looks at the answer:
 * it asserts something of it or has a package that judges, or it compares or
 * needs it after a question of its own. */
export function looksAtAnswer(
  sf: ts.SourceFile,
  { sources, asksIn }: Askers
): boolean {
  const askers = asksIn(sf);
  if (askers.length > 0 && importsOf(sf).some((i) => JUDGES.test(i.specifier)))
    return true;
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
