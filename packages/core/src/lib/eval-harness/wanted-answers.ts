/**
 * What a test says that a call gives: `''` for `expect(await ask('x')).toBe('')`.
 * With that, a test that only waits for what the code gives without the call can
 * be told from one that needs the call. TypeScript AST only, pure.
 */
import ts from 'typescript';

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
