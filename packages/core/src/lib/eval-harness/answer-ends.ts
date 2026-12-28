/**
 * What an eval does with the answers that it gets: something there may judge
 * them (a comparison, an assertion, a scorer, another model), or they are only
 * shown. Each answer is followed from the code that asks for it to every place
 * where it ends, also in the functions of the repository that get it. A place
 * of a form that is not known here may judge it. Syntax only, no file access.
 */
import ts from 'typescript';

import { enclosingFunction, unwrap } from './ast';
import { functionBehind } from './callees';
import { globalName, isLog, KEEPS } from './checks';
import { givenIn, isAround, usesInFile } from './sure-uses';
import { namesOf } from './test-files';
import { importBehind } from './trace-client';
import { isAssignment, readsOf } from './variables';

/** Methods that compare a value with another one, or ask something of it. */
const COMPARES =
  /^(?:includes|startsWith|endsWith|match(?:All)?|search|(?:lastI|i)ndexOf|localeCompare|equals|has|some|every|find\w*|filter)$/;
/** Methods that put a value in a list or a map. */
const ADDS = /^(?:push|unshift|add|set|append)$/;
/** The functions that they get are given each part of a list, or what a promise
 * holds. */
const GETS_VALUE = /^(?:map|flatMap|forEach|then)$/;
/** Packages that only run a function, some at a time or again, or that only
 * colour a text. */
const PASSES_ON =
  /^(?:p-[\w-]+|async-retry|chalk|picocolors|kleur|ansis|colorette)$/;
const OF_TESTS = /^(?:it|test|describe|(?:before|after)(?:Each|All)?)$/;
const SHOWS = /^(?:console\.\w+|process\.std(?:out|err)\.write)$/;

/** The value goes on in what is around it. */
const goesOn = (p: ts.Node, e: ts.Node) =>
  isAround(p) ||
  ts.isSpreadElement(p) ||
  ts.isTemplateSpan(p) ||
  ts.isTemplateExpression(p) ||
  ts.isArrayLiteralExpression(p) ||
  ts.isObjectLiteralExpression(p) ||
  ts.isObjectLiteralElement(p) ||
  ts.isArrowFunction(p) ||
  ((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
    p.expression === e) ||
  (ts.isConditionalExpression(p) && p.condition !== e) ||
  (ts.isPrefixUnaryExpression(p) &&
    p.operator === ts.SyntaxKind.ExclamationToken) ||
  (ts.isBinaryExpression(p) &&
    /^(?:\+|\?\?|\|\||,)$/.test(p.operatorToken.getText()));

/** `answers` for `answers.all[0]`. */
function rootOf(e: ts.Expression): ts.Identifier | null {
  let x = unwrap(e);
  while (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x))
    x = unwrap(x.expression);
  return ts.isIdentifier(x) ? x : null;
}
/** Whether a statement does no more than show something. */
const isShown = (s: ts.Statement | undefined): boolean =>
  !s ||
  (ts.isBlock(s)
    ? s.statements.every(isShown)
    : ts.isExpressionStatement(s) && isLog(s.expression));

/** Whether something may judge the values that come from `starts`. */
export function mayJudge(
  starts: readonly ts.Node[],
  sources: ReadonlyMap<string, ts.SourceFile>
): boolean {
  // The set grows while it is read.
  const seen = new Set(starts);
  /** The variables and functions whose uses are in it. */
  const done = new Set<object>();
  const addAll = (key: object, uses: () => readonly ts.Node[]) => {
    if (done.has(key)) return;
    done.add(key);
    for (const use of uses()) seen.add(use);
  };
  const hold = (name: ts.Node | undefined) => {
    for (const id of givenIn(name)) {
      const reads = readsOf(id);
      addAll(reads, () => reads);
    }
  };
  /** What a function gives back goes to those that call it. */
  const giveBack = (f: ts.Node) => {
    const owner = ts.isClassElement(f) ? f.parent : f;
    const isNamed =
      ts.isFunctionDeclaration(owner) || ts.isClassDeclaration(owner);
    if (!isNamed) seen.add(owner);
    else if (owner.name) addAll(owner, () => usesInFile(owner.name!));
  };
  /** `f` gets the value, at the place `i` or at any. */
  const handTo = (f: ts.Expression, i?: number): boolean => {
    const own = functionBehind(f, sources);
    own?.parameters.forEach((p, at) => {
      if (i === undefined || at === i || p.dotDotDotToken) hold(p.name);
    });
    return !!own;
  };
  type Call = ts.CallExpression | ts.NewExpression;
  /** Whether a call may judge the value `e` that it gets. */
  const judges = (call: Call, e: ts.Node): boolean => {
    const { expression: callee } = call;
    if (isLog(call) || SHOWS.test(callee.getText())) return false;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
    const list = ADDS.test(name) ? rootOf(callee) : null;
    if (list) hold(list);
    else seen.add(call);
    const from = importBehind(call.getSourceFile(), callee)?.ref.specifier;
    return !(
      list ||
      KEEPS.test(globalName(call)) ||
      GETS_VALUE.test(name) ||
      OF_TESTS.test(namesOf(callee)[0]?.text ?? '') ||
      PASSES_ON.test(from ?? '') ||
      handTo(callee, call.arguments!.indexOf(e as ts.Expression))
    );
  };
  /** The same for one that is made with it: `ask('x')`, `answer.includes('y')`. */
  const asks = (call: Call, e: ts.Node): boolean => {
    seen.add(call);
    const name = ts.isPropertyAccessExpression(e) ? e.name.text : '';
    // `answers.map((a) => …)`, `ask('x').then(console.log)`
    const given = GETS_VALUE.test(name) ? (call.arguments ?? []) : [];
    return (
      COMPARES.test(name) ||
      given.some((f) => !handTo(f) && !SHOWS.test(f.getText()))
    );
  };

  for (const e of seen) {
    const { parent: p } = e;
    if (goesOn(p, e)) seen.add(p);
    else if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      if ((p.expression === e ? asks : judges)(p, e)) return true;
    } else if (ts.isVariableDeclaration(p)) hold(p.name);
    else if (ts.isForOfStatement(p)) hold(p.initializer);
    else if (isAssignment(p) && p.right === e) {
      const to = rootOf(p.left);
      if (!to) return true;
      hold(to);
      seen.add(p);
    } else if (ts.isReturnStatement(p)) giveBack(enclosingFunction(p)!);
    else if (
      !ts.isExpressionStatement(p) &&
      !ts.isVoidExpression(p) &&
      !(isAssignment(p) && p.left === e) &&
      !(
        ts.isIfStatement(p) &&
        isShown(p.thenStatement) &&
        isShown(p.elseStatement)
      )
    )
      return true;
  }
  return false;
}
