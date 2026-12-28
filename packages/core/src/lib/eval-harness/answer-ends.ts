/**
 * What an eval does with the answers that it gets: something there may judge
 * them (a comparison, an assertion, a scorer, another model), or they are only
 * shown. Each answer is followed from the code that asks for it to every place
 * where it ends. A place of a form that is not known here may judge it. Syntax
 * only, no file access.
 */
import ts from 'typescript';

import { unwrap } from './ast';
import { globalName, isLog, KEEPS } from './checks';
import { givenIn, isAround } from './sure-uses';
import { isAssignment, readsOf } from './variables';

/** Methods that compare a value with another one, or ask something of it. */
const COMPARES =
  /^(?:includes|startsWith|endsWith|match(?:All)?|search|(?:lastI|i)ndexOf|localeCompare|equals|has|some|every|find\w*|filter)$/;
/** Methods that put a value in a list or a map. */
const ADDS = /^(?:push|unshift|add|set|append)$/;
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
export function mayJudge(starts: readonly ts.Node[]): boolean {
  // The set grows while it is read.
  const seen = new Set(starts);
  /** The variables whose uses are in it. */
  const held = new Set<readonly ts.Node[]>();
  const hold = (name: ts.Node | undefined) => {
    for (const id of givenIn(name)) {
      const reads = readsOf(id);
      if (held.has(reads)) continue;
      held.add(reads);
      for (const read of reads) seen.add(read);
    }
  };
  type Call = ts.CallExpression | ts.NewExpression;
  /** Whether a call may judge the value that it gets. */
  const judges = (call: Call): boolean => {
    const { expression: callee } = call;
    if (isLog(call) || SHOWS.test(callee.getText())) return false;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
    const list = ADDS.test(name) ? rootOf(callee) : null;
    if (list) hold(list);
    else seen.add(call);
    return !list && !KEEPS.test(globalName(call));
  };
  /** The same for one that is made with it: `ask('x')`, `answer.includes('y')`. */
  const asks = (call: Call, e: ts.Node): boolean => {
    seen.add(call);
    return ts.isPropertyAccessExpression(e) && COMPARES.test(e.name.text);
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
    } else if (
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
