/**
 * What an expression gives when the values of the parameters around it are
 * known: `!text.trim()` for `''`. Only a few forms of the language are read, and
 * every other one is not known. No code is run. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { unwrap } from './ast';
import { functionBehind, returnsOf } from './callees';
import { declarationOf, literalText } from './classify-provider';
import { importedAs, type Sources } from './trace-client';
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
const MAX_LENGTH = 100_000;
const SAME_TEXT = /^(?:trim(?:Start|End)?|to(?:String|(?:Lower|Upper)Case))$/;
const ASKS_TEXT = /^(?:includes|startsWith|endsWith)$/;

const COMPARED: Readonly<Record<string, (a: Plain, b: Plain) => Plain>> = {
  '===': (a, b) => a === b,
  '!==': (a, b) => a !== b,
  '==': (a, b) => a == b,
  '!=': (a, b) => a != b,
  '<': (a, b) => a! < b!,
  '<=': (a, b) => a! <= b!,
  '>': (a, b) => a! > b!,
  '>=': (a, b) => a! >= b!,
};

export function valuesGiven(
  sources: Sources,
  /** Whether the code of a file runs: a test may replace it. */
  isReal: (file: string) => boolean = () => true
) {
  let left = 0;
  const isHere = (n: ts.Node) => isReal(n.getSourceFile().fileName);
  /** The function that `e` names, when its own code runs. */
  const functionOf = (e: ts.Expression) => {
    const fn = functionBehind(e, sources);
    return fn && isHere(fn) ? fn : undefined;
  };

  /** The value of a variable that gets only one. */
  function heldBy(id: ts.Identifier, at: ts.BindingName, scope: Scope): Value {
    const { read: reads, values } = historyOf(id);
    if (!ts.isIdentifier(at) || reads.some(isPartSet)) return UNKNOWN;
    if (scope.has(at)) return values.length === 0 ? scope.get(at) : UNKNOWN;
    const isConst = declarationOf(id)?.parent.flags === ts.NodeFlags.Const;
    return isConst && values.length === 1 ? read(values[0], scope) : UNKNOWN;
  }
  function named(id: ts.Identifier, scope: Scope): Value {
    if (id.text === 'undefined') return undefined;
    const at = writtenAt(id);
    if (!at) {
      const from = importedAs({ id, sources });
      return from && ts.isExpression(from) && isHere(from)
        ? read(from, NOTHING)
        : UNKNOWN;
    }
    return heldBy(id, at, scope);
  }

  /** What a function that only gives one value back gives for these. */
  function applied(f: ts.Expression, given: Value[], scope: Scope): Value {
    if (f.getText() === 'Boolean') return holds(given[0]) ?? UNKNOWN;
    const fn = functionOf(f);
    const isShort =
      fn?.body && (!ts.isBlock(fn.body) || fn.body.statements.length === 1);
    const [back] = isShort ? returnsOf(fn) : [];
    return back ? read(back, bound({ fn: fn!, given, scope })) : UNKNOWN;
  }

  function askedOf(on: string, name: string, a: Value): Value {
    if (SAME_TEXT.test(name)) return on[name as 'trim']();
    if (ASKS_TEXT.test(name) && typeof a === 'string')
      return on[name as 'includes'](a);
    const isShort = typeof a === 'number' && on.length * a <= MAX_LENGTH;
    return name === 'repeat' && isShort && a >= 0 ? on.repeat(a) : UNKNOWN;
  }
  function called(x: ts.CallExpression, scope: Scope): Value {
    const { expression: f } = x;
    const given = () => x.arguments.map((a) => read(a, scope));
    if (!ts.isPropertyAccessExpression(f)) return applied(f, given(), scope);
    const { text: name } = f.name;
    const on = read(f.expression, scope);
    if (isNone(on) && ts.isOptionalChain(x)) return undefined;
    return typeof on === 'string' ? askedOf(on, name, given()[0]) : UNKNOWN;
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
    if (ts.isTypeOfExpression(x)) {
      const v = read(x.expression, scope);
      return v === UNKNOWN ? UNKNOWN : typeof v;
    }
    if (ts.isConditionalExpression(x)) {
      const v = holds(read(x.condition, scope));
      if (v === undefined) return UNKNOWN;
      return read(v ? x.whenTrue : x.whenFalse, scope);
    }
    if (ts.isBinaryExpression(x)) return either(x, scope);
    if (ts.isPropertyAccessExpression(x)) {
      const on = read(x.expression, scope);
      if (isNone(on)) return ts.isOptionalChain(x) ? undefined : UNKNOWN;
      return typeof on === 'string' && x.name.text === 'length'
        ? on.length
        : UNKNOWN;
    }
    return ts.isCallExpression(x) ? called(x, scope) : UNKNOWN;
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
    functionOf,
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
