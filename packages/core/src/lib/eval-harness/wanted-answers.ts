/**
 * What a test says that a call gives: `''` for `expect(await ask('x')).toBe('')`.
 * With that, a test that only waits for what the code gives without the call can
 * be told from one that needs the call. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer } from './ast';
import { isFunction } from './callees';
import { namedAs } from './callers';
import { nameOf } from './checks';
import { literalText } from './classify-provider';
import { holds, type Value, UNKNOWN } from './given-values';
import { chainOf, isAround, valueNamesIn } from './sure-uses';
import { lastName, namesOf } from './test-files';
import { readsOf } from './variables';

export interface Wanted {
  /** `ok` when only `answer.ok` is looked at. */
  part?: string;
  /** The value, and how it is written when no variable is in it: one of the test
   * is not that of the app. For an error: its text or its class. */
  value?: Value;
  text?: string;
  isError?: boolean;
  /** It is only in the answer: `toContain('May')`, `toMatch(/May/)`. */
  isPart?: boolean;
  /** `toBeFalsy()` */
  isFalsy?: boolean;
  /** Parts of an object as they are written: `ok:false`, `error:` for any; null
   * for one with a variable. */
  parts?: (string | null)[];
}

const plain = (text: string) => text.replace(/[\s;,]+/g, '');
/** `ok:false` for each part of `{ ok: false }`. */
const partsIn = (e: ts.Expression | undefined): string[] =>
  e && ts.isObjectLiteralExpression(e)
    ? e.properties.map((p) => plain(p.getText()))
    : [];

const hasNames = (e: ts.Node) =>
  valueNamesIn(e).some((id) => id.text !== 'undefined');
/** How a value is written; nothing when it is not all there. */
const writtenAs = (e: ts.Expression) => (hasNames(e) ? undefined : e.getText());

type Chained = ts.CallExpression | ts.PropertyAccessExpression;
const IS_SAME =
  /^(?:toBe|to(?:Strict)?Equal|(?:strict|deep|deepStrict)?equal)$/i;
const IS_PART = /^(?:toContain|toMatch|includes?|match|contains?)$/;
const FAILS = /^(?:rejects|throws|toThrow(?:Error)?)$/;
/** They throw for a value that does not fit: `Input.parse(body)`. */
const CHECKS = /^(?:parse(?:Async)?|(?:assert|validate|ensure)[A-Z]?\w*)$/;
/** Tests that let the model itself fail. */
const lets = oncePer((sf: ts.SourceFile) =>
  /\bthrow\b|Promise\.reject|mockReject|(?<!assert)\.rejects\(/.test(sf.text)
);
const IS: Readonly<Record<string, Value>> = {
  toBeUndefined: undefined,
  toBeNull: null,
};

/** What the test says of a value; nothing for what is not read. */
export function wantedOf(
  answer: ts.Node,
  read: (e: ts.Expression) => Value
): Wanted[] {
  const seen = new Set<ts.Node>();
  const look = (e: ts.Node, part?: string): Wanted[] => {
    const { parent: p } = e;
    if (seen.has(e)) return [];
    seen.add(e);
    if (isAround(p)) return look(p, part);
    // `expect(() => ask('x')).toThrow()`
    if (ts.isArrowFunction(p) && ts.isCallExpression(p.parent))
      return look(p, part).filter((w) => w.isError);
    if (ts.isPropertyAccessExpression(p) && !part) {
      const by = p.parent;
      if (!ts.isCallExpression(by) || by.expression !== p)
        return look(p, p.name.text);
      // `ask('x').then((out) => expect(out).toBe(''))`
      const [next] = p.name.text === 'then' ? by.arguments : [];
      const name =
        next && isFunction(next) ? next.parameters[0]?.name : undefined;
      return name && ts.isIdentifier(name)
        ? readsOf(name).flatMap((id) => look(id))
        : [];
    }
    if (ts.isVariableDeclaration(p) && p.initializer === e) {
      const names = ts.isIdentifier(p.name)
        ? [{ name: p.name, own: part }]
        : p.name.elements.flatMap((n) =>
            ts.isBindingElement(n) && ts.isIdentifier(n.name) && !part
              ? [{ name: n.name, own: (n.propertyName ?? n.name).getText() }]
              : []
          );
      return names.flatMap(({ name, own }) =>
        readsOf(name).flatMap((id) => look(id, own))
      );
    }
    // `assert(out === '')`, `expect(out === '').toBe(true)`
    if (ts.isBinaryExpression(p) && /^===?$/.test(p.operatorToken.getText())) {
      const other = p.left === e ? p.right : p.left;
      const by = ts.isCallExpression(p.parent) && chainOf(p.parent).getText();
      const isTrue =
        by && /^assert(?:\.ok)?\(|\.(?:toBe\(true\)|toBeTruthy\(\))$/.test(by);
      return isTrue
        ? [{ part, value: read(other), text: writtenAs(other) }]
        : [];
    }
    if (!ts.isCallExpression(p) || p.expression === e) return [];
    const whole = chainOf(p);
    const names = namesOf(whole).map((n) => n.text);
    if (!ts.isCallExpression(whole) || names.some((n) => /^not/i.test(n)))
      return [];
    const by = lastName(whole);
    const other = [...whole.arguments].find((a) => a !== e);
    if (FAILS.test(by))
      // Any error may be that of the model.
      return other || !lets(whole.getSourceFile())
        ? [{ isError: true, text: other?.getText() }]
        : [];
    if (by === 'toBeFalsy') return [{ part, isFalsy: true }];
    if (by === 'toMatchObject' && !part && other)
      if (ts.isObjectLiteralExpression(other) && other.properties.length > 0)
        return [
          {
            parts: other.properties.map((p) =>
              hasNames(p) ? null : plain(p.getText())
            ),
          },
        ];
    if (by === 'toHaveProperty' && !part && other) {
      const [name, value] = whole.arguments;
      const text = value ? writtenAs(value) : '';
      const own = `${literalText(name)}:${plain(text ?? '')}`;
      return [{ parts: [text === undefined ? null : own] }];
    }
    const isPart = IS_PART.test(by);
    if ((isPart || IS_SAME.test(by)) && other)
      return [{ part, value: read(other), text: writtenAs(other), isPart }];
    return by in IS ? [{ part, value: IS[by] }] : [];
  };
  return look(answer);
}

/** Whether a text has all words of one side of `/too (?:long|short)/i`. */
function hasWords(said: string, pattern: string): boolean {
  if (!pattern.startsWith('/')) return false;
  const low = said.toLowerCase();
  return pattern
    .toLowerCase()
    .split('|')
    .map((side) => side.match(/[\w ]{3,}/g) ?? [])
    .some((words) => words.length > 0 && words.every((w) => low.includes(w)));
}
/** Whether an error that is thrown is the one that the test waits for. */
function isThatError(thrown: ts.Expression, text: string | undefined): boolean {
  if (text === undefined) return true;
  const said = thrown.getText();
  if (/^\w+$/.test(text)) return said.startsWith(`new ${text}(`);
  return /^['"`]/.test(text)
    ? said.includes(text.slice(1, -1))
    : hasWords(said, text);
}

/** A call that throws for a value that does not fit. */
export const isCheck = (n: ts.Node): boolean =>
  ts.isCallExpression(n) && CHECKS.test(nameOf(n.expression));

/** Whether a way out gives what the test waits for. */
export function isGivenBy(
  out: ts.Expression | ts.ReturnStatement | ts.ThrowStatement,
  { part, value, text, isError, isPart, isFalsy, parts }: Wanted,
  read: (e: ts.Expression | undefined, part?: string) => Value
): boolean {
  if (ts.isThrowStatement(out))
    return !!isError && isThatError(out.expression, text);
  const e = ts.isReturnStatement(out) ? out.expression : out;
  if (isError) return text === undefined && isCheck(out);
  const given = read(e, part);
  if (isFalsy) return holds(given) === false;
  if (parts) {
    const own = partsIn(e);
    return parts.every((p) =>
      own.some((o) => (p?.endsWith(':') ? `${o}:`.startsWith(p) : o === p))
    );
  }
  if (isPart && typeof given === 'string')
    return typeof value === 'string'
      ? given.includes(value)
      : !!text && hasWords(given, text);
  if (given !== UNKNOWN && value !== UNKNOWN && given === value) return true;
  return !part && !!e && !!text && plain(e.getText()) === plain(text);
}

/** `expect(create).not.toHaveBeenCalled()`, `equal(create.mock.callCount(), 0)` */
const NOT_ASKED =
  /\bexpect\(((?:[^()]|\([^()]*\))*)\)\.(?:not\.(?:toHaveBeenCalled|toBeCalled)\(\)|(?:toHaveBeenCalled|toBeCalled)Times\(0\))|\bequal\(([\w.]{1,100})\.mock\.(?:callCount\(\)|calls\.length),\s*0\)/gi;
const CLEARS = /\bmock(?:Clear|Reset)\(|\b(?:clear|reset)AllMocks\(/;
/** So much of a test is read after a call. */
const MAX_AFTER = 5_000;
/** Whether the test says after a call that the function `name` was not asked. */
export function isUnasked(call: ts.CallExpression, name: string): boolean {
  const end = enclosingFunction(call)?.end ?? call.end;
  const { text } = call.getSourceFile();
  const after = text.slice(call.end, Math.min(end, call.end + MAX_AFTER));
  const [here] = after.split(CLEARS);
  if (!name) return false;
  return [...here.matchAll(NOT_ASKED)].some(([, a, b]) => {
    const asked = /\w+(?=\W*$)/.exec(a ?? b ?? '')?.[0] ?? '';
    const own = asked.toLowerCase().replace(/mock|spy|stub|fake|fn|_/g, '');
    return own.endsWith(name.toLowerCase());
  });
}

/** `400`: the code says no before it asks the model. With 429 the model may be
 * the one that says so. */
const isRefusal = (v: Value | undefined) =>
  v === false || (typeof v === 'number' && v >= 400 && v < 500 && v !== 429);
const plainIn = (e: ts.Expression | undefined): Value => {
  if (e && ts.isNumericLiteral(e)) return Number(e.text);
  const text = e?.getText();
  return text === 'true' || text === 'false' ? text === 'true' : UNKNOWN;
};
/** `app.request('/ask')`, `POST(new Request(…))`: its answer has a status. */
const isRequest = (call: ts.CallExpression) =>
  /^(?:request|fetch)$/.test(lastName(call)) ||
  call.arguments.some(
    (a) => ts.isNewExpression(a) && /Request$/.test(a.expression.getText())
  );
/** So many uses of one helper are read. */
const MAX_USES = 200;

/** The calls of the function that gives `e` back: `const post = (body) =>
 * app.request('/ask', { body })`. */
function callsAround(e: ts.Node): ts.CallExpression[] {
  const { parent: p } = e;
  if (isAround(p)) return callsAround(p);
  if (!ts.isReturnStatement(p) && !isFunction(p)) return [];
  const fn = ts.isReturnStatement(p) ? enclosingFunction(p) : p;
  const name = fn && isFunction(fn) ? namedAs(fn) : undefined;
  const uses = name && ts.isIdentifier(name) ? readsOf(name) : [];
  return uses
    .slice(0, MAX_USES)
    .flatMap(({ parent }) => (ts.isCallExpression(parent) ? [parent] : []));
}
/** Whether the test says that every answer to a request is a refusal. When a
 * test of the file lets the model fail, that one asks it. */
export const isRefused = oncePer((request: ts.CallExpression): boolean => {
  const seen = new Set<ts.Node>();
  const look = (call: ts.CallExpression): boolean => {
    if (seen.has(call)) return false;
    seen.add(call);
    const whole = chainOf(call);
    // `request(app).post('/ask').send({}).expect(400)`
    const said: Value[] = [];
    for (let e: ts.Node = whole; e !== call; e = (e as Chained).expression)
      if (ts.isCallExpression(e) && lastName(e) === 'expect')
        said.push(plainIn(e.arguments[0]));
    for (const { part = '', value, isFalsy } of wantedOf(whole, plainIn))
      if (part === 'ok' && isRequest(call)) said.push(isFalsy ? false : value);
      else if (/^status(?:Code)?$/.test(part)) said.push(value);
    const known = said.filter((v) => v !== UNKNOWN);
    if (known.length > 0) return known.every(isRefusal);
    const others = callsAround(whole);
    return others.length > 0 && others.every(look);
  };
  return !lets(request.getSourceFile()) && look(request);
});
