/**
 * What an expression gives when the values of the parameters around it are
 * known: `!text` for `''`. Only a few forms of the language are read, and
 * every other one is not known. No code is run. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { unwrap } from './ast';
import { literalText } from './classify-provider';
import { historyOf, isPartSet, writtenAt } from './variables';

export const UNKNOWN = Symbol('unknown');
type Plain = string | number | boolean | null | undefined;
export type Value = Plain | typeof UNKNOWN;
/** What each parameter holds, by the place where it is declared. */
export type Scope = ReadonlyMap<ts.Node, Value>;
export const NOTHING: Scope = new Map();

const isNone = (v: Value): v is null | undefined =>
  v === null || v === undefined;
/** Whether a condition holds; undefined when that is not known. */
export const holds = (v: Value): boolean | undefined =>
  v === UNKNOWN ? undefined : !!v;

/** So many expressions are read for one question. */
const MAX_READ = 300;

const COMPARED: Readonly<Record<string, (a: Plain, b: Plain) => Plain>> = {
  '===': (a, b) => a === b,
  '!==': (a, b) => a !== b,
  '<': (a, b) => a! < b!,
  '>': (a, b) => a! > b!,
};

export function valuesGiven() {
  let left = 0;
  /** The value of a parameter that is not set again. */
  function heldBy(id: ts.Identifier, at: ts.BindingName, scope: Scope): Value {
    const { read: reads, values } = historyOf(id);
    const isSet = values.length > 0 || reads.some(isPartSet);
    return ts.isIdentifier(at) && scope.has(at) && !isSet
      ? scope.get(at)
      : UNKNOWN;
  }
  function named(id: ts.Identifier, scope: Scope): Value {
    if (id.text === 'undefined') return undefined;
    const at = writtenAt(id);
    return at ? heldBy(id, at, scope) : UNKNOWN;
  }

  function either(x: ts.BinaryExpression, scope: Scope): Value {
    const by = x.operatorToken.getText();
    const a = read(x.left, scope);
    if (/^(?:&&|\|\||\?\?)$/.test(by)) {
      if (a === UNKNOWN) {
        // `unknown || true` holds, whatever the first one is.
        const b = by === '??' ? undefined : holds(read(x.right, scope));
        return b === (by === '||') ? b : UNKNOWN;
      }
      const isDone = by === '??' ? !isNone(a) : holds(a) === (by === '||');
      return isDone ? a : read(x.right, scope);
    }
    const b = read(x.right, scope);
    return a !== UNKNOWN && b !== UNKNOWN && COMPARED[by]
      ? COMPARED[by](a, b)
      : UNKNOWN;
  }

  function read(e: ts.Expression, scope: Scope): Value {
    if (left-- <= 0) return UNKNOWN;
    const x = unwrap(e);
    const text = literalText(x);
    if (text !== null) return text;
    if (ts.isNumericLiteral(x)) return Number(x.text);
    if (x.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (x.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (x.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isIdentifier(x)) return named(x, scope);
    if (ts.isPrefixUnaryExpression(x)) {
      const v = holds(read(x.operand, scope));
      const isNot = x.operator === ts.SyntaxKind.ExclamationToken;
      return isNot && v !== undefined ? !v : UNKNOWN;
    }
    if (ts.isBinaryExpression(x)) return either(x, scope);
    return UNKNOWN;
  }

  /** The values around the code of a function that gets these. */
  function bound({
    fn,
    given,
    scope,
  }: {
    fn: ts.FunctionLikeDeclaration;
    given: readonly Value[];
    scope: Scope;
  }): Scope {
    const out = new Map(scope);
    fn.parameters.forEach((p, i) => {
      const value = p.dotDotDotToken ? UNKNOWN : given[i];
      const usual = value === undefined && p.initializer;
      out.set(p.name, usual ? read(usual, out) : value);
    });
    return out;
  }

  return {
    valueOf: (e: ts.Expression, scope: Scope): Value => {
      left = MAX_READ;
      return read(e, scope);
    },
    bound: (at: Parameters<typeof bound>[0]): Scope => {
      left = MAX_READ;
      return bound(at);
    },
  };
}
