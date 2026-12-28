/**
 * What a test says that a call gives: `''` for `expect(await ask('x')).toBe('')`.
 * With that, a test that only waits for what the code gives without the call can
 * be told from one that needs the call. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer } from './ast';
import { isFunction } from './callees';
import { namedAs } from './callers';
import { type Value, UNKNOWN } from './given-values';
import { chainOf, isAround } from './sure-uses';
import { lastName, namesOf } from './test-files';
import { readsOf } from './variables';

export interface Wanted {
  /** `ok` when only `answer.ok` is looked at. */
  part?: string;
  /** The value, and how it is written. For an error: its text or its class. */
  value?: Value;
  text?: string;
  isError?: boolean;
}

type Chained = ts.CallExpression | ts.PropertyAccessExpression;
const IS_SAME =
  /^(?:toBe|to(?:Strict)?Equal|(?:strict|deep|deepStrict)?equal)$/i;
const FAILS = /^(?:rejects|throws|toThrow(?:Error)?)$/;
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
      const isAsked =
        ts.isCallExpression(p.parent) && p.parent.expression === p;
      return isAsked ? [] : look(p, p.name.text);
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
    if (!ts.isCallExpression(p) || p.expression === e) return [];
    const whole = chainOf(p);
    const names = namesOf(whole).map((n) => n.text);
    if (!ts.isCallExpression(whole) || names.some((n) => /^not/i.test(n)))
      return [];
    const by = lastName(whole);
    const other = [...whole.arguments].find((a) => a !== e);
    if (FAILS.test(by)) return [{ isError: true, text: other?.getText() }];
    if (IS_SAME.test(by) && other)
      return [{ part, value: read(other), text: other.getText() }];
    return by in IS ? [{ part, value: IS[by] }] : [];
  };
  return look(answer);
}

const plain = (text: string) => text.replace(/[\s;,]+/g, '');

/** Whether an error that is thrown is the one that the test waits for. */
function isThatError(thrown: ts.Expression, text: string | undefined): boolean {
  if (text === undefined) return true;
  if (/^\w+$/.test(text)) return thrown.getText().startsWith(`new ${text}(`);
  // `/too (?:long|short)/i`, `'too long'`
  const words = text.toLowerCase().match(/[\w ]{3,}/g) ?? [];
  const said = thrown.getText().toLowerCase();
  return words.some((w) => said.includes(w));
}

/** Whether a way out gives what the test waits for. */
export function isGivenBy(
  out: ts.Expression | ts.ReturnStatement | ts.ThrowStatement,
  { part, value, text, isError }: Wanted,
  read: (e: ts.Expression | undefined, part?: string) => Value
): boolean {
  if (ts.isThrowStatement(out))
    return !!isError && isThatError(out.expression, text);
  const e = ts.isReturnStatement(out) ? out.expression : out;
  const given = read(e, part);
  if (isError) return false;
  if (given !== UNKNOWN && value !== UNKNOWN && given === value) return true;
  return !part && !!e && !!text && plain(e.getText()) === plain(text);
}

/** `400`: the code says no before it asks the model. */
const isRefusal = (v: Value | undefined) =>
  typeof v === 'number' && v >= 400 && v < 500;
const numberIn = (e: ts.Expression | undefined): Value =>
  e && ts.isNumericLiteral(e) ? Number(e.text) : UNKNOWN;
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
/** Whether the test says that every answer to a request is a refusal. */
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
        said.push(numberIn(e.arguments[0]));
    for (const { part, value } of wantedOf(whole, numberIn))
      if (/^status(?:Code)?$/.test(part ?? '')) said.push(value);
    const known = said.filter((v) => v !== UNKNOWN);
    if (known.length > 0) return known.every(isRefusal);
    const others = callsAround(whole);
    return others.length > 0 && others.every(look);
  };
  return look(request);
});
