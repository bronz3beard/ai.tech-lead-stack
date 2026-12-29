/**
 * Checks of an eval that only look whether there is an answer: `assert.ok(a)`,
 * `a.length > 0`, `typeof a === 'string'`. Any answer passes them, so they say
 * nothing about it. Syntax only, no file access.
 */
import ts from 'typescript';

import { enclosingFunction, parseSource, unwrap } from './ast';
import { functionBehind, returnsOf } from './callees';
import { bindingOf, declaredAs } from './classify-provider';
import { givenBy } from './kept-answers';
import { valueOf } from './options';
import {
  chainOf,
  firstName,
  givenIn,
  isAround,
  loadsModule,
  memberAsked,
  textOf,
} from './sure-uses';
import { namesOf } from './test-files';
import type { Sources } from './trace-client';
import { isEmpty, readsOf } from './variables';

/** What a check says when it holds: there is an answer, or there is none; or
 * only how many there are. */
export type Says = 'there' | 'none' | 'count';
const other = (says: Says): Says =>
  says === 'count' ? says : says === 'there' ? 'none' : 'there';

type Member = ts.PropertyAccessExpression | ts.ElementAccessExpression;
export const isMember = (n: ts.Node): n is Member =>
  ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);

/** Members that hold the whole answer; any other one is a part of it. */
const WHOLE =
  /^(?:texts?|contents?|outputs?|output_?(?:text|parsed)|messages?|choices|candidates|parts|delta|answers?|responses?|repl(?:y|ies)|results?|completions?|data|body|object|raw|length|size)$/i;
/** `answer.isRefund`, `answer.has_refund` */
const YES_NO =
  /^(?:is|has|had|was|are|can|could|should|does|did|needs?|may|must|will|contains?|allows?)(?![a-z])/;
/** `answer.mentions('Paris')`, `answer.similarity(want)` */
const JUDGES =
  /mention|similar|distance|agree|pass|check|verif|valid|match|equal|contain|includ|correct|compar|cites|covers|scor|grad|judg/i;
/** Methods of texts and lists. Any other one may be that of the code that asks:
 * `llm.client.ask('x')`. */
const OF_VALUES =
  /^(?:trim\w*|to[A-Z]\w*|normalize|replace\w*|sp?lice|sub\w+|split|concat|join|at|pop|shift|push|keys|values|entries|flat\w*|sort|reverse|get|char\w+|map|forEach|reduce|then|includes|startsWith|endsWith|match\w*|search|\w*[iI]ndexOf|localeCompare|equals|some|every|find\w*|filter)$/;

export const judgesByName = (method: string) =>
  YES_NO.test(method) || (JUDGES.test(method) && !OF_VALUES.test(method));

/** `answer.split('Answer:')`: behind the first one there may be no part. */
const isCut = (e: ts.Expression): boolean => {
  const from = valueOf(e);
  return (
    ts.isCallExpression(from) && /\.split$/.test(from.expression.getText())
  );
};
/** `.b` of `a.b.c(…)`, with the name of the method at its end. */
export function methodAfter(
  p: Member
): { name: string; isOwn: boolean } | null {
  let x: ts.Node = p;
  while (
    isAround(x.parent) ||
    (isMember(x.parent) && x.parent.expression === x)
  )
    x = x.parent;
  const isCalled = ts.isCallExpression(x.parent) && x.parent.expression === x;
  const name =
    isCalled && ts.isPropertyAccessExpression(x) ? x.name.text : null;
  return name === null ? null : { name, isOwn: x === p };
}
/** The name of the part of an answer that a member asks for; null when it gives
 * the whole of it. `names` are the members in which the eval keeps answers. */
export function partAsked(
  p: Member,
  names: ReadonlySet<string>
): string | null {
  const name = memberAsked(p);
  if (name === null) {
    const at = ts.isElementAccessExpression(p) && p.argumentExpression;
    return at && at.getText() !== '0' && isCut(p.expression) ? '' : null;
  }
  const method = methodAfter(p);
  if (method && judgesByName(method.name)) return name;
  const isWhole =
    WHOLE.test(name) ||
    names.has(name) ||
    (method && (method.isOwn || !OF_VALUES.test(method.name)));
  return isWhole ? null : name;
}
/** The same for a name that a pattern gives: `isRefund` of `{ isRefund }`. */
export function partNamed(
  id: ts.Identifier,
  names: ReadonlySet<string>
): string | null {
  let part: string | null = null;
  let at: ts.Node = id.parent;
  for (; ts.isBindingElement(at); at = at.parent.parent) {
    if (!ts.isObjectBindingPattern(at.parent)) continue;
    const name = firstName(at);
    if (at.dotDotDotToken || !(WHOLE.test(name) || names.has(name)))
      part = name;
  }
  const [list, own] = [id.parent.parent, id.parent];
  if (
    ts.isArrayBindingPattern(list) &&
    ts.isVariableDeclaration(list.parent) &&
    list.elements[0] !== own &&
    list.parent.initializer &&
    isCut(list.parent.initializer)
  )
    return '';
  if (part === null || YES_NO.test(part)) return part;
  // `const { ask } = await import('../src/a')`
  const isCode =
    (ts.isVariableDeclaration(at) &&
      at.initializer &&
      loadsModule(unwrap(at.initializer))) ||
    readsOf(id).some(
      ({ parent: p }) =>
        ts.isCallExpression(p) && p.expression.getText() === id.text
    );
  return isCode ? null : part;
}
/** The member in which `p` keeps the value `e`: `a` of `{ a: e }` and of
 * `row.a = e`. */
export function keptAs(p: ts.Node, e: ts.Node): string | null {
  if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p))
    return textOf(p.name) ?? p.name.getText();
  return ts.isBinaryExpression(p) &&
    p.right === e &&
    p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    isMember(p.left)
    ? memberAsked(p.left)
    : null;
}

const COMPARISON = /^(?:[=!]==?|[<>]=?|in|instanceof)$/;
const ASKS = /^(?:includes|startsWith|endsWith|some|every|has|test)$/;
/** Whether an expression gives a yes or no, by its form. */
function isYesNo(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isPrefixUnaryExpression(x))
    return x.operator === ts.SyntaxKind.ExclamationToken;
  if (ts.isBinaryExpression(x))
    return (
      COMPARISON.test(x.operatorToken.getText()) ||
      (/^(?:&&|\|\|)$/.test(x.operatorToken.getText()) && isYesNo(x.right))
    );
  if (ts.isPropertyAccessExpression(x)) return YES_NO.test(x.name.text);
  const callee = ts.isCallExpression(x) && x.expression;
  return callee
    ? callee.getText() === 'Boolean' ||
        (ts.isPropertyAccessExpression(callee) &&
          (ASKS.test(callee.name.text) || YES_NO.test(callee.name.text)))
    : /^(?:true|false)$/.test(x.getText());
}
/** Whether a function that asks the model gives a yes or no: then `assert(…)`
 * of it says what the answer has to be. */
export function givesYesNo(asker: ts.Node, sources: Sources): boolean {
  if (!ts.isIdentifier(asker)) return false;
  const f = functionBehind(asker, sources);
  return (
    YES_NO.test(asker.text) ||
    (!!f &&
      (/\bboolean\b/.test(f.type?.getText() ?? '') ||
        returnsOf(f).some(isYesNo)))
  );
}
/** Whether an expression is no more than a score, a yes or no, or nothing:
 * `answer ? 1 : 0`. */
export function isScore(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isConditionalExpression(x))
    return isScore(x.whenTrue) && isScore(x.whenFalse);
  if (ts.isObjectLiteralExpression(x))
    return x.properties.every(
      (p) => ts.isPropertyAssignment(p) && isScore(p.initializer)
    );
  return ts.isLiteralExpression(x) || isEmpty(x) || isYesNo(x) || isShare(x);
}
/** `passed / answers.length`, but not `answer.length / 100` */
const isShare = (x: ts.Expression): boolean =>
  ts.isBinaryExpression(x) &&
  x.operatorToken.kind === ts.SyntaxKind.SlashToken &&
  lengthOf(x.right) !== null &&
  (!lengthOf(x.left) || /\.filter\(/.test(x.left.getText()));
/** Whether a function gives nothing else. */
export const givesScore = (f: ts.FunctionLikeDeclaration): boolean =>
  returnsOf(f).every(isScore);

/** `a` for `a.length` and `(a?.length ?? 0)`. */
function lengthOf(e: ts.Node): ts.Expression | null {
  const x = ts.isExpression(e) ? unwrap(e) : e;
  if (ts.isBinaryExpression(x))
    return x.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
      ? lengthOf(x.left)
      : null;
  return ts.isPropertyAccessExpression(x) &&
    /^(?:length|size)$/.test(x.name.text)
    ? x.expression
    : null;
}
/** Whether it is a list that the eval makes of its answers. */
function isOwnList(e: ts.Expression, steps = 5): boolean {
  const x = unwrap(e);
  if (steps === 0) return false;
  if (ts.isArrayLiteralExpression(x)) return true;
  if (ts.isIdentifier(x)) {
    const values = [bindingOf(x), ...(givenBy(x) ?? [])];
    return values.some((value) => !!value && isOwnList(value, steps - 1));
  }
  if (!ts.isCallExpression(x) || !ts.isPropertyAccessExpression(x.expression))
    return false;
  const { expression: from, name } = x.expression;
  if (from.getText() === 'Promise') return true;
  // `texts.map(ask)`, but not `answer.split(' ').map(…)`
  return /^(?:map|flatMap)$/.test(name.text)
    ? !/\.(?:split|match)\w*\(/.test(from.getText())
    : /^(?:filter|slice|concat|sort|reverse)$/.test(name.text) &&
        isOwnList(from, steps - 1);
}
/** `answers.filter(…)`, `answers.find(…)` */
export const isPick = ({ expression: e }: ts.CallExpression) =>
  ts.isPropertyAccessExpression(e) &&
  /^(?:filter|find|findLast)$/.test(e.name.text);
/** `rows` for `rows.map((r) => r.q)` and `rows.sort()`. */
const listBehind = (e: ts.Expression): ts.Expression => {
  let x = valueOf(e);
  while (
    ts.isCallExpression(x) &&
    ts.isPropertyAccessExpression(x.expression) &&
    /^(?:map|sort|slice)$/.test(x.expression.name.text)
  )
    x = valueOf(x.expression.expression);
  return x;
};
const isEmptyList = (e: ts.Expression) =>
  ts.isArrayLiteralExpression(unwrap(e)) &&
  (unwrap(e) as ts.ArrayLiteralExpression).elements.length === 0;
/** Whether the list that `pick` gives is compared with a known one: which
 * questions have an answer. */
export function isComparedList(pick: ts.CallExpression): boolean {
  const todo: ts.Expression[] = [pick];
  const seen = new Set<ts.Node>();
  for (const e of todo) {
    if (seen.has(e)) continue;
    seen.add(e);
    const { parent: p } = e;
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name))
      todo.push(...readsOf(p.name));
    else if (
      isMember(p) &&
      ts.isCallExpression(p.parent) &&
      /^(?:map|sort|slice)$/.test(memberAsked(p) ?? '')
    )
      todo.push(p.parent);
    else if (isAround(p) && ts.isExpression(p)) todo.push(p);
    const claims = claimsOf(p, e) ?? [];
    if (
      claims.some(
        ({ by, args: [to] }) =>
          SAME.test(by) && !!to && !isWritten(to) && !isEmptyList(to)
      )
    )
      return true;
  }
  return false;
}
/** `/\S/`, `/.+/`: each text fits. */
const ANY_TEXT = /^\/\^?(?:\.|\\[Sw]|\[\\s\\S\])[+*]?\$?\/[a-z]*$/;
const isAnyText = (e: ts.Node | undefined) =>
  !!e && ts.isRegularExpressionLiteral(e) && ANY_TEXT.test(e.text);
/** `z.string().min(1)`: each text fits. */
function isTextSchema(e: ts.Expression, steps = 9): boolean {
  const x = valueOf(e);
  if (!ts.isCallExpression(x) || !ts.isPropertyAccessExpression(x.expression))
    return false;
  const { expression: from, name } = x.expression;
  if (name.text === 'string') return ts.isIdentifier(from);
  const isAny =
    name.text === 'min'
      ? /^[01]$/.test(x.arguments[0]?.getText() ?? '')
      : /^(?:nonempty|trim|to(?:Low|Upp)erCase|describe|optional|null(?:able|ish))$/.test(
          name.text
        );
  return isAny && steps > 0 && isTextSchema(from, steps - 1);
}
/** `z.string().parse(answer)`: the answer goes on in what it gives. */
export const isTextParse = (p: ts.Node): boolean =>
  ts.isCallExpression(p) &&
  ts.isPropertyAccessExpression(p.expression) &&
  /^(?:safeP|p)arse(?:Async)?$/.test(p.expression.name.text) &&
  isTextSchema(p.expression.expression);
/** `answer.match(/.+/)`: it gives the answer, or nothing. */
export const isAnyMatch = (p: ts.Node): boolean =>
  ts.isCallExpression(p) &&
  ts.isPropertyAccessExpression(p.expression) &&
  p.expression.name.text === 'match' &&
  isAnyText(p.arguments[0]);
/** `[null, '']` */
function isNothings(e: ts.Expression): boolean {
  const x = valueOf(e);
  return (
    ts.isArrayLiteralExpression(x) &&
    x.elements.length > 0 &&
    x.elements.every(isEmpty)
  );
}

/** The member that a value was: also for the name in `({ status }) => …`. */
function memberOf(e: ts.Node): string | null {
  if (!ts.isIdentifier(e)) return memberAsked(e);
  const d = declaredAs(e);
  const names = d
    ? [d.name]
    : enclosingFunction(e)?.parameters.map((p) => p.name);
  const isIn = (n: ts.Node | undefined) =>
    !!n &&
    ts.isObjectBindingPattern(n) &&
    givenIn(n).some((id) => id.text === e.text);
  return names?.some(isIn) ? e.text : null;
}
/** What `r.status` of `Promise.allSettled` and `r.success` of `safeParse` say
 * when they are `to`. */
function heldBy(e: ts.Node, to: ts.Expression): Says | null {
  const held = `${memberOf(e)} ${textOf(to) ?? to.getText()}`;
  if (/^(?:status fulfilled|success true)$/.test(held)) return 'there';
  return /^(?:status rejected|success false)$/.test(held) ? 'none' : null;
}

/** How a sign reads from the other side: `0 < a.length`. */
const TURNED: Readonly<Record<string, string>> = {
  '<': '>',
  '>': '<',
  '<=': '>=',
  '>=': '<=',
};
/** What a comparison says about whether there is an answer; null when it says
 * more. */
function saidBy(p: ts.BinaryExpression, e: ts.Node): Says | null {
  const isLeft = p.left === e;
  const to = isLeft ? p.right : p.left;
  const sign = p.operatorToken.getText();
  const by = isLeft ? sign : (TURNED[sign] ?? sign);
  if (!/^(?:[=!]==?|[<>]=?)$/.test(by)) return null;
  const isEqual = /^===?$/.test(by);
  const isOther = by.startsWith('!');
  const same: Says = isOther ? 'there' : 'none';
  if ((isEqual || isOther) && isEmpty(to)) return same;
  const held = isEqual || isOther ? heldBy(e, to) : null;
  if (held) return isOther ? other(held) : held;
  if (lengthOf(e)) {
    const said = `${by.slice(0, 2)}${to.getText()}`;
    if (/^(?:>0|>=1|!=0)$/.test(said)) return 'there';
    return /^(?:<=0|<1|==0)$/.test(said) ? 'none' : null;
  }
  if (!ts.isExpression(e) || !ts.isTypeOfExpression(unwrap(e))) return null;
  if (textOf(to) === 'undefined') return same;
  return textOf(to) === 'string' ? other(same) : null;
}
const IS_THERE =
  /^(?:isString|isDefined|isPresent|(?:isN|n)ot(?:Empty|Nil|Null|Undefined))$/;
const IS_NONE =
  /^(?:isEmpty|isBlank|isNil|isNull|isUndefined|isNullOrUndefined)$/;
/** What `p` says about whether there is an answer `e`, when that is all that it
 * gives: `!e`, `e !== ''`, `Boolean(e)`. */
export function saysAt(p: ts.Node, e: ts.Node): Says | null {
  if (ts.isPrefixUnaryExpression(p))
    return p.operator === ts.SyntaxKind.ExclamationToken ? 'none' : null;
  if (ts.isBinaryExpression(p)) return saidBy(p, e);
  if (ts.isPropertyAccessExpression(p)) {
    const { expression: of, name } = p;
    if (name.text === 'error' && isTextParse(valueOf(of))) return 'none';
    return name.text === 'length' && isOwnList(of) ? 'count' : null;
  }
  if (!ts.isCallExpression(p)) return null;
  const { expression: callee, arguments: args } = p;
  const name = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : callee.getText();
  if (callee === e)
    return /^(?:some|every)$/.test(name) && args[0]?.getText() === 'Boolean'
      ? 'there'
      : null;
  // `answers.every((a) => a)`: what the function gives for each of them
  if (name === 'Boolean' || /^(?:some|every)$/.test(name)) return 'there';
  if (/^assert/.test(callee.getText())) return null;
  if (IS_THERE.test(name)) return 'there';
  if (IS_NONE.test(name)) return 'none';
  if (!ts.isPropertyAccessExpression(callee)) return null;
  if (name === 'includes' && isNothings(callee.expression)) return 'none';
  return name === 'test' && isAnyText(callee.expression) ? 'there' : null;
}
/** Whether `p` runs one of two ways by the value `e`. */
export const isCondition = (p: ts.Node, e: ts.Node) =>
  ((ts.isIfStatement(p) || ts.isWhileStatement(p) || ts.isDoStatement(p)) &&
    p.expression === e) ||
  ((ts.isConditionalExpression(p) || ts.isForStatement(p)) &&
    p.condition === e) ||
  (ts.isBinaryExpression(p) &&
    p.left === e &&
    p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken);

const FAILS = /^(?:throw\b|process\.exit(?:\((?!0?\))|Code\s*=))/;
/** `{ console.error('none'); process.exit(1); }` */
export const failsIn = (s: ts.Statement | undefined): boolean =>
  !!s &&
  (ts.isBlock(s) ? [...s.statements] : [s]).some((one) =>
    FAILS.test(one.getText())
  );

/** One thing that an assertion says of a value: `not` and `toBe('')`. */
interface Claim {
  by: string;
  isNot: boolean;
  args: readonly ts.Expression[];
}
/** Of chai, without brackets: `expect(a).to.not.be.empty`. */
const WORDS = /^(?:ok|exists?|empty|null|undefined|true|false)$/;
/** `a.should` of `a.should.equal('y')` */
export const isShould = (p: ts.Node): p is ts.PropertyAccessExpression =>
  ts.isPropertyAccessExpression(p) &&
  p.name.text === 'should' &&
  ts.isPropertyAccessExpression(p.parent);
/** What an assertion says of the value `e`; null when `p` is none, and nothing
 * when `e` is only shown with it. */
function claimsOf(p: ts.Node, e: ts.Node): Claim[] | null {
  if (ts.isCallExpression(p) && p.expression !== e) {
    const at = p.arguments.indexOf(e as ts.Expression);
    const names = namesOf(p.expression).map((n) => n.text);
    const by = names.at(-1) ?? '';
    if (!/^expect/.test(names[0] ?? '') && names.join('.') !== 'should') {
      if (at > 0 && THERE.test(by)) return [];
      const args = p.arguments.filter((a) => a !== e);
      const isNot = names.includes('not');
      return at === 0 || at === 1 ? [{ by, isNot, args }] : null;
    }
    if (at > 0) return [];
  } else if (!isShould(p)) return null;
  const whole = chainOf(p);
  const claims: Claim[] = [];
  let isNot = false;
  for (let x: ts.Node = p; x !== whole; x = x.parent) {
    const { parent } = x;
    if (!ts.isPropertyAccessExpression(parent)) continue;
    const name = parent.name.text;
    const call = parent.parent;
    if (ts.isCallExpression(call) && call.expression === parent)
      claims.push({ by: name, isNot, args: call.arguments });
    else if (name === 'not') isNot = true;
    else if (WORDS.test(name)) claims.push({ by: name, isNot, args: [] });
  }
  return claims.length > 0 ? claims : null;
}

const THERE =
  /^(?:assert|invariant|ok|isOk|exists?|(?:isT|t)ruthy|toBe(?:Truthy|Defined|String)|(?:isS|[sS])tring|(?:isD|d)efined|(?:isN|n)ot(?:Empty|Nil|Null|Undefined))$/;
const NONE =
  /^(?:toBe(?:Null|Undefined|Falsy|Nil|Nullish|Nullable|Empty)|empty|null|undefined)$/;
const SAME =
  /^(?:toBe|to(?:Strict)?Equal|(?:strict|deep|deepStrict)?[eE]quals?|eql?|is)$/;
const DIFFERS = /^(?:not(?:Strict|Deep|DeepStrict)?Equal|not|isNot)$/;
const IS_TYPE = /^(?:an?|toBeTypeOf|typeOf|toBeInstanceOf|instanceOf)$/;
const MORE = /^(?:toBeGreaterThan|isAbove|above|gt|greaterThan)$/;
const AT_LEAST =
  /^(?:toBeGreaterThanOrEqual|isAtLeast|least|gte|greaterThanOrEqual)$/;
const HAS_LENGTH = /^(?:toHaveLength|length(?:Of)?)$/;
const MATCHES = /^(?:toMatch|match(?:es)?)$/;
const SATISFIES = /^(?:toS|s)atisf(?:y|ies)$/;

/** `expect.any(String)`, `{ text: expect.any(String) }` */
function isAny(e: ts.Expression | undefined): boolean {
  if (!e) return false;
  if (ts.isObjectLiteralExpression(e))
    return (
      e.properties.length > 0 &&
      e.properties.every(
        (p) =>
          ts.isPropertyAssignment(p) &&
          WHOLE.test(p.name.getText()) &&
          isAny(p.initializer)
      )
    );
  return /^expect\.(?:any\(String\)|anything\(\))$/.test(e.getText());
}
/** Whether a claim about the answer `e` holds for any answer. */
function isWeak({ by, isNot, args: [to] }: Claim, e: ts.Node): boolean {
  if (THERE.test(by)) return !isNot;
  if (NONE.test(by)) return isNot;
  // `expect(() => z.string().parse(answer)).not.toThrow()`
  if (/^(?:toT|t)hrow/.test(by))
    return isNot && ts.isArrowFunction(e) && returnsOf(e).every(isTextParse);
  const held = to && heldBy(e, to);
  if (held && (SAME.test(by) || DIFFERS.test(by)))
    return (held === 'none') === (isNot || DIFFERS.test(by));
  if (SATISFIES.test(by)) return !isNot && to?.getText() === 'Boolean';
  const list = lengthOf(e);
  if (HAS_LENGTH.test(by) && to)
    return isNot ? to.getText() === '0' : isOwnList(e as ts.Expression);
  if (DIFFERS.test(by) || (SAME.test(by) && isNot))
    return !!to && (isEmpty(to) || (!!list && to.getText() === '0'));
  if (isNot) return false;
  // `rows.filter((r) => !r.got)` is to be empty.
  const from = ts.isExpression(e) ? listBehind(e) : null;
  if (SAME.test(by) && to && isEmptyList(to) && from)
    return ts.isCallExpression(from) && isPick(from);
  if (list && MORE.test(by)) return to?.getText() === '0';
  if (list && AT_LEAST.test(by)) return /^[01]$/.test(to?.getText() ?? '');
  if (MATCHES.test(by)) return isAnyText(to);
  if (IS_TYPE.test(by))
    return /^(?:["']string["']|String)$/.test(to?.getText() ?? '');
  const isType = ts.isExpression(e) && ts.isTypeOfExpression(unwrap(e));
  return SAME.test(by) && (isType ? textOf(to) === 'string' : isAny(to));
}
/** Whether an assertion only says that there is an answer `e`, or shows it. */
export function isWeakClaim(p: ts.Node, e: ts.Node): boolean {
  const claims = claimsOf(p, e);
  return claims
    ? claims.every((c) => isWeak(c, e))
    : ts.isCallExpression(p) && NOT_IN.test(p.expression.getText());
}
/** `expect([null, '']).not.toContain(answer)` */
const NOT_IN =
  /^expect\(\[(?:null|undefined|''|""|[\s,])+\]\)\.not\.toContain(?:Equal)?$/;
/** Where the functions of `expect(answer).toSatisfy((x) => !!x)` read the
 * answer; null when it says more, or one of them is not written in the
 * repository. */
export function satisfiedIn(
  p: ts.Node,
  e: ts.Node,
  sources: Sources
): ts.Node[] | null {
  const more = claimsOf(p, e)?.filter((c) => !isWeak(c, e)) ?? [];
  const reads: ts.Node[] = [];
  for (const { by, isNot, args } of more) {
    const f = !isNot && SATISFIES.test(by) && args[0];
    const name = f && functionBehind(f, sources)?.parameters[0]?.name;
    if (!name || !ts.isIdentifier(name)) return null;
    reads.push(...readsOf(name));
  }
  return more.length > 0 ? reads : null;
}

/** What a value says about whether there is an answer; null for a number that is
 * made of many of them. */
function saysOf(
  e: ts.Node,
  said: ReadonlyMap<ts.Node, Says>,
  steps = 5
): Says | null {
  const x = ts.isExpression(e) ? unwrap(e) : e;
  const known = said.get(x);
  if (known || steps === 0) return known ?? null;
  if (ts.isConditionalExpression(x))
    return saysOf(x.condition, said, steps - 1);
  if (ts.isPrefixUnaryExpression(x)) {
    const says = saysOf(x.operand, said, steps - 1);
    return says && other(says);
  }
  const value = ts.isIdentifier(x) && bindingOf(x);
  return value ? saysOf(value, said, steps - 1) : null;
}
const isWritten = (e: ts.Expression | undefined) =>
  !e ||
  ts.isLiteralExpression(e) ||
  isEmpty(e) ||
  /^(?:true|false)$/.test(e.getText());
/** What an assertion says that a yes or no has to be; `known` when that depends
 * on the question. */
function wantedBy({ by, isNot, args: [to] }: Claim): boolean | 'known' | null {
  if (THERE.test(by) || /^(?:true|isTrue)$/.test(by)) return !isNot;
  if (NONE.test(by) || /^(?:false|isFalse|notOk|isNotOk|falsy)$/.test(by))
    return isNot;
  if (!SAME.test(by) && !DIFFERS.test(by)) return null;
  if (!isWritten(to)) return 'known';
  const text = to?.getText();
  const isTrue = text === 'true' || (text === 'false' ? false : null);
  return isTrue === null ? null : isTrue !== (isNot || DIFFERS.test(by));
}
/** Whether what is done with a value that says whether there is an answer is
 * more than to want one: there is to be none, or it is known for which
 * questions there is one. */
export function wantsMore({
  p,
  e,
  said,
}: {
  p: ts.Node;
  e: ts.Node;
  said: ReadonlyMap<ts.Node, Says>;
}): boolean {
  const says = saysOf(e, said);
  if (!says || says === 'count') return false;
  if (ts.isBinaryExpression(p))
    return (
      /^[=!]==?$/.test(p.operatorToken.getText()) &&
      !isWritten(p.left === e ? p.right : p.left)
    );
  if (ts.isIfStatement(p))
    return failsIn(says === 'there' ? p.thenStatement : p.elseStatement);
  return (claimsOf(p, e) ?? []).some((c) => {
    const wanted = wantedBy(c);
    return wanted === 'known' || wanted === (says === 'none');
  });
}

/** In the settings of an eval: the functions that say how good an answer is. */
const SCORERS = /^(?:scores|scorers?|evaluators?|graders?|metrics|assert)$/;
const SCORER = /^(?:scorer?|evaluat(?:e|or)|fn|value|handler|check)$/;
/** What such a function gets the answer as. */
const OUTPUT =
  /^(?:outputs?|modelOutput|actual|answers?|results?|response|completion|text)$/;
/** `output.length / 100`: the longer the better. */
const BY_LENGTH = /\.length[\s)]{0,9}[*/]/;

/** The function in one scorer, when it is written in the repository. */
function scorerIn(
  e: ts.Expression,
  sources: Sources,
  steps = 4
): ts.FunctionLikeDeclaration | undefined {
  const own = functionBehind(e, sources);
  if (own || steps === 0) return own;
  const x = valueOf(e);
  // `createScorer({ name, scorer: ({ output }) => … })`
  if (ts.isCallExpression(x)) {
    for (const a of x.arguments) {
      const found = scorerIn(a, sources, steps - 1);
      if (found) return found;
    }
    return undefined;
  }
  if (!ts.isObjectLiteralExpression(x)) return undefined;
  const p = x.properties.find((p) => p.name && SCORER.test(p.name.getText()));
  if (p && ts.isMethodDeclaration(p)) return p;
  if (!p || !ts.isPropertyAssignment(p)) return undefined;
  // `{ type: 'javascript', value: 'output.length > 0' }`
  const code = textOf(p.initializer);
  if (code === null) return scorerIn(p.initializer, sources, steps - 1);
  if (!/\btype:\s{0,9}["']javascript["']/.test(x.getText())) return undefined;
  const [st] = parseSource({
    path: 'a.ts',
    text: `(output) => (${code})`,
  }).statements;
  return st && ts.isExpressionStatement(st) && ts.isArrowFunction(st.expression)
    ? st.expression
    : undefined;
}
/** Where a scorer reads the answer in what it gets; null when no name tells. */
function answersOf(name: ts.BindingName): ts.Node[] | null {
  if (ts.isIdentifier(name)) {
    const all = readsOf(name);
    const members = all
      .map((id) => id.parent)
      .filter((m) => isMember(m) && OUTPUT.test(memberAsked(m) ?? ''));
    return members.length > 0 ? members : [...all];
  }
  const found = name.elements.flatMap((e) => {
    if (!ts.isBindingElement(e)) return [];
    if (OUTPUT.test(firstName(e)))
      return [givenIn(e).flatMap((id) => [...readsOf(id)])];
    // `({ run, example }) => run.outputs.answer === example.outputs.answer`
    return firstName(e) === 'run' ? [answersOf(e.name) ?? []] : [];
  });
  return found.length > 0 ? found.flat() : null;
}
/** Where the scorers that a package gets read the answer; null when one of them
 * is not written in the repository, or there is none. */
export function scoredIn(
  p: ts.Node,
  e: ts.Node,
  sources: Sources
): ts.Node[] | null {
  if (!ts.isCallExpression(p) || p.expression === e) return null;
  if (functionBehind(p.expression, sources)) return null;
  const found: ts.Expression[] = [];
  const seen = new Set<ts.Node>();
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionLike(n) || seen.has(n)) return;
    seen.add(n);
    const value =
      ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)
        ? valueOf(ts.isPropertyAssignment(n) ? n.initializer : n.name)
        : undefined;
    if (value && SCORERS.test((n as ts.PropertyAssignment).name.getText()))
      found.push(
        ...(ts.isArrayLiteralExpression(value) ? value.elements : [value])
      );
    else if (value) visit(value);
    else ts.forEachChild(n, visit);
  };
  for (const a of p.arguments) visit(valueOf(a));
  const scorers = found.map((e) => scorerIn(e, sources));
  if (scorers.length === 0) return null;
  const reads: ts.Node[] = [];
  for (const f of scorers) {
    if (!f || BY_LENGTH.test(f.getText())) return null;
    const name = f.parameters[0]?.name;
    const own = name ? answersOf(name) : [];
    if (!own) return null;
    reads.push(...own);
  }
  return reads;
}
