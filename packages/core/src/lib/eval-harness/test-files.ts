/**
 * What a test file runs. One that imports some code, and has no test that
 * surely runs, proves nothing about that code. Syntax only, no file access.
 */
import ts from 'typescript';

import {
  callsOf,
  importsOf,
  objectKeys,
  oncePer,
  requiresOf,
  unwrap,
} from './ast';
import { declaredAs } from './classify-provider';
import { NOT_WRITTEN } from './not-written';

/** The names of a callee, from the left: `it`, `each` for `it.each(rows)(…)`
 * and `` it.each`…`(…) ``; none for another form. */
export function namesOf(e: ts.Expression): ts.Identifier[] {
  if (ts.isIdentifier(e)) return [e];
  if (ts.isCallExpression(e)) return namesOf(e.expression);
  if (ts.isTaggedTemplateExpression(e)) return namesOf(e.tag);
  if (!ts.isPropertyAccessExpression(e) || !ts.isIdentifier(e.name)) return [];
  const before = namesOf(e.expression);
  return before.length > 0 ? [...before, e.name] : [];
}
/** `skip` for `test.skip(…)` and `forEach` for `['a'].forEach(…)`. */
export const lastName = ({ expression: e }: ts.CallExpression) =>
  ts.isPropertyAccessExpression(e) ? e.name.text : e.getText();

const isFunction = (e: ts.Node) =>
  ts.isArrowFunction(e) || ts.isFunctionExpression(e);

/** Whether `it` is the one of the runner: a global, an import, from a
 * `require` or `base.extend(…)`; not `const it = key ? test : test.skip`. */
function isRunners(name: ts.Identifier): boolean {
  const d = declaredAs(name);
  if (d === undefined) return true;
  const from = d && ts.isVariableDeclaration(d) && d.initializer;
  const made = from && unwrap(from);
  return (
    !!made &&
    ts.isCallExpression(made) &&
    /^(?:require|extend)$/.test(lastName(made))
  );
}

/** After `it` or `describe`, these run it. Any other may leave it out. */
const RUNS =
  /^(?:only|each|for|prop|concurrent|sequential|serial|parallel|shuffle|failing|fails)$/;
/** `{ skip: true }`, `{ ignore: !key }` */
const leavesOut = (settings: ts.ObjectLiteralExpression) =>
  settings.properties.some(
    (p) =>
      /^(?:skip|todo|ignore)$/.test(p.name?.getText() ?? '') &&
      !/:\s*false$/.test(p.getText())
  );

/** `it('x', …)`, `it.each(rows)('x', …)`, `t.test('x', …)`; not `test.step`. */
const NAMES_TEST =
  /(?:^|\.)[xf]?(?:it|test|specify)(?!\.(?:describe|step|extend|before|after))(?:\.|$)/;
export const isTestCall = (n: ts.Node) =>
  ts.isCallExpression(n) &&
  NAMES_TEST.test(
    namesOf(n.expression)
      .map((name) => name.text)
      .join('.')
  );

/** `throw new Error('Not written yet')`, `expect.fail('Not written yet')` */
function isOpenLine(n: ts.Node): boolean {
  const stop = ts.isThrowStatement(n) ? n.expression : n;
  const isStop =
    ts.isThrowStatement(n) ||
    (ts.isCallExpression(n) && lastName(n) === 'fail');
  if (!isStop || !(ts.isCallExpression(stop) || ts.isNewExpression(stop)))
    return false;
  const [says] = stop.arguments ?? [];
  const text = says && (ts.isTemplateExpression(says) ? says.head : says);
  return (
    !!text &&
    (ts.isStringLiteralLike(text) || ts.isTemplateHead(text)) &&
    text.text.startsWith(NOT_WRITTEN)
  );
}

/** What of `n` runs whatever the values are; all of it when null. */
function sureParts(n: ts.Node): ts.Node[] | null {
  if (ts.isIfStatement(n) || ts.isSwitchStatement(n)) return [n.expression];
  if (ts.isConditionalExpression(n)) return [n.condition];
  if (ts.isCatchClause(n)) return [];
  return ts.isBinaryExpression(n) &&
    /^(?:&&|\|\||\?\?)$/.test(n.operatorToken.getText())
    ? [n.left]
    : null;
}

const findsOpenLine = (n: ts.Node, skips: (n: ts.Node) => boolean): boolean => {
  const next = (c: ts.Node) => !skips(c) && findsOpenLine(c, skips);
  return (
    isOpenLine(n) ||
    (sureParts(n)?.some(next) ?? ts.forEachChild(n, next) ?? false)
  );
};
/** Whether a file has a line that a person still has to write, and that no
 * condition can pass by. */
export const hasOpenLine = oncePer(
  (sf: ts.SourceFile): boolean =>
    sf.text.includes(NOT_WRITTEN) && findsOpenLine(sf, () => false)
);
/** The same for a file or a test, apart from the tests in it: those are read
 * one by one. */
export const isOpen = oncePer(
  (node: ts.Node): boolean =>
    hasOpenLine(node.getSourceFile()) && findsOpenLine(node, isTestCall)
);

/** Whether a call is a test or a group of tests, and runs by its own words. */
function kindOf(call: ts.CallExpression): 'test' | 'group' | null {
  const names = namesOf(call.expression);
  const text = names.map((n) => n.text).join('.');
  const [, test, group, after] =
    /^(?:(?:Deno|QUnit|tap)\.)?(?:((?:it|test|specify|fit)(?!\.describe))|((?:test\.)?(?:describe|context|suite|fdescribe)))\b(.*)$/.exec(
      text
    ) ?? [];
  if (!test && !group) return null;
  const { arguments: args } = call;
  const settings = args.filter(ts.isObjectLiteralExpression);
  const hasCode =
    args.some(isFunction) ||
    settings.some((s) => objectKeys(s).includes('fn')) ||
    // `it('x', checks)`, but not the rows in `it.each(rows)`.
    (args.length > 1 && !/\.(?:each|for)$/.test(text));
  const isRun =
    hasCode &&
    !settings.some(leavesOut) &&
    after.split('.').every((n) => !n || RUNS.test(n)) &&
    isRunners(names[0]) &&
    !(test && isOpen(call));
  return isRun ? (test ? 'test' : 'group') : null;
}

/** `it`, `xit`, `describe` */
const TEST = /^[xf]?(?:it|test|specify|describe|context|suite)$/;
export const isTestName = (name = '') => TEST.test(name);
/** `t.skip('no key')`, `test.skip(!key, 'needs a key')`; not `it.skip('x', …)`,
 * which is another test. */
export function isSkip(call: ts.CallExpression): boolean {
  if (!/^(?:skip|fixme|todo|pending)$/.test(lastName(call))) return false;
  const [first, ...others] = call.arguments;
  const isTest =
    TEST.test(namesOf(call.expression)[0]?.text ?? '') &&
    !!first &&
    ts.isStringLiteralLike(first);
  return !isTest && !others.some(isFunction);
}

/** Whether what comes after a statement may not run. */
const mayLeave = (s: ts.Statement): boolean =>
  (ts.isIfStatement(s) && /\breturn\b/.test(s.getText())) ||
  (ts.isExpressionStatement(s) &&
    ts.isCallExpression(s.expression) &&
    isSkip(s.expression));

/** Whether loading the file surely leads to `node`: around it are only loops,
 * groups that run and functions that the file calls. */
function isReached(node: ts.Node, seen: readonly ts.Node[] = []): boolean {
  const { parent } = node;
  if (ts.isSourceFile(node)) return true;
  if (ts.isBlock(parent) || ts.isSourceFile(parent)) {
    const before = parent.statements.filter((s) => s.end <= node.pos);
    return !before.some(mayLeave) && isReached(parent, seen);
  }
  if (!ts.isFunctionLike(parent))
    return (
      (ts.isExpressionStatement(parent) ||
        ts.isIterationStatement(parent, false) ||
        ts.isAwaitExpression(parent) ||
        ts.isVoidExpression(parent) ||
        // `it('x', …).timeout(100)`
        ts.isPropertyAccessExpression(parent) ||
        ts.isCallExpression(parent)) &&
      isReached(parent, seen)
    );
  const at = parent.parent;
  if (ts.isCallExpression(at))
    return (
      (kindOf(at) === 'group' || /^(?:forEach|map)$/.test(lastName(at))) &&
      isReached(at, seen)
    );
  const named = ts.isFunctionDeclaration(parent) ? parent : at;
  const name = ts.getNameOfDeclaration(named as ts.Declaration)?.getText();
  return (
    !seen.includes(parent) &&
    callsOf(node.getSourceFile()).some(
      (c) =>
        c.callee === name &&
        c.receiver === null &&
        isReached(c.node, [...seen, parent])
    )
  );
}

/** What a runner calls beside its tests: `beforeEach`, `test.step`; and the rows
 * of `it.each`. */
const AROUND_TESTS = /^(?:(?:before|after)(?:Each|All)?|step|extend|each|for)$/;
/** Whether a call surely runs the function that it gets, by what is known of
 * test runners: `it.skip('x', …)` and `it.skipIf(!key)('x', …)` need not. */
export function runsCode(call: ts.CallExpression): boolean {
  const names = namesOf(call.expression).map((n) => n.text);
  const at = names.findIndex((n) => TEST.test(n));
  if (at < 0 || AROUND_TESTS.test(names.at(-1)!)) return true;
  const kind = kindOf(call);
  // `t.test('x', …)` in a test
  const isInner = at > 0 && names[0] !== 'Deno' && names[0] !== 'QUnit';
  return isInner
    ? names.slice(at + 1).every((n) => RUNS.test(n)) &&
        !isOpen(call) &&
        !call.arguments.some(
          (a) => ts.isObjectLiteralExpression(a) && leavesOut(a)
        )
    : kind === 'group' || (kind === 'test' && isReached(call));
}

/** Whether a file has no tests of the runner of Node, which then runs the file
 * itself as one test. */
export const isProgram = (sf: ts.SourceFile): boolean =>
  ![...importsOf(sf).map((i) => i.specifier), ...requiresOf(sf)].includes(
    'node:test'
  );

/** Whether at least one test of the file surely runs. */
export const hasTest = oncePer((sf: ts.SourceFile): boolean => {
  const some = (node: ts.Node, fits: (c: ts.CallExpression) => boolean) => {
    const visit = (n: ts.Node): boolean =>
      (ts.isCallExpression(n) && fits(n)) ||
      (ts.forEachChild(n, visit) ?? false);
    return visit(node);
  };
  return some(
    sf,
    (call) => kindOf(call) === 'test' && !some(call, isSkip) && isReached(call)
  );
});

const READS_SETTING = /\b(?:process|import\.meta)\.env\b/;
const LEAVES_OUT = /\.(?:skip(?:If)?|runIf)\b|\bskip\s*:/;
/** Whether a file with tests leaves some of them out by a setting:
 * `describe.skipIf(!key)`. Such a test mostly waits for the key of a real
 * model. */
export const waitsForSetting = (sf: ts.SourceFile): boolean =>
  READS_SETTING.test(sf.text) && LEAVES_OUT.test(sf.text);
