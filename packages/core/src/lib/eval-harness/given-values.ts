/**
 * What an expression gives when the values of the parameters around it are
 * known: `!text.trim()` for `''`. Only a few forms of the language are read, and
 * every other one is not known. No code is run. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { literalText } from './classify-provider';
import { filledIn } from './empty-cases';
import { isChanged } from './options';
import { importedAs, type Sources } from './trace-client';
import { historyOf, isPartSet, writtenAt } from './variables';

export const UNKNOWN = Symbol('unknown');
/** An object that is written out, with the values around it. */
interface Made {
  object: ts.ObjectLiteralExpression;
  scope: Scope;
}
interface List {
  items: readonly Value[];
}
type Plain = string | number | boolean | null | undefined;
export type Value = Plain | List | Made | typeof UNKNOWN;
/** What each parameter and each variable of a loop holds, by the place where it
 * is declared. */
export type Scope = ReadonlyMap<ts.Node, Value>;
export const NOTHING: Scope = new Map();

const isPlain = (v: Value): v is Plain =>
  v === null || (typeof v !== 'object' && v !== UNKNOWN);
const isNone = (v: Value): v is null | undefined =>
  v === null || v === undefined;
export const isList = (v: Value): v is List =>
  typeof v === 'object' && v !== null && 'items' in v;
const isMade = (v: Value): v is Made =>
  typeof v === 'object' && v !== null && 'object' in v;
/** Whether a condition holds; undefined when that is not known. */
export const holds = (v: Value): boolean | undefined =>
  v === UNKNOWN ? undefined : !isPlain(v) || !!v;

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

/** `text` for `text: …` and for `'text': …` */
const keyOf = (name: ts.Node) => literalText(name) ?? name.getText();
/** What a function gives back that does nothing else. */
function onlyReturnOf(fn: ts.FunctionLikeDeclaration | undefined) {
  if (!fn?.body || !ts.isBlock(fn.body)) return fn?.body as ts.Expression;
  const [first] = fn.body.statements;
  return first && ts.isReturnStatement(first) ? first.expression : undefined;
}

/** The names that a file gives to others: `export const on = …`, `export { on }`,
 * `module.exports = { on }`. */
const givenOut = oncePer((sf: ts.SourceFile) => {
  const names = sf.statements.flatMap((st) => {
    if (ts.isVariableStatement(st))
      return st.modifiers
        ? st.declarationList.declarations.map((d) => d.name.getText())
        : [];
    const text = st.getText();
    const isOut = /^(?:export\s*(?:\{|default\b)|(?:module\.)?exports\b)/.test(
      text
    );
    return (isOut && text.match(/\w+/g)) || [];
  });
  return new Set(names);
});

/** `count++`, `({ text } = next)`, `for (text of all)` */
const isMoved = (id: ts.Identifier) =>
  isPartSet(id) ||
  ts.isPostfixUnaryExpression(id.parent) ||
  (ts.isPrefixUnaryExpression(id.parent) &&
    id.parent.operator !== ts.SyntaxKind.ExclamationToken);
const areMoved = oncePer((reads: readonly ts.Identifier[]) =>
  reads.some(isMoved)
);
const historyAt = oncePer(historyOf);

export function valuesGiven(
  sources: Sources,
  {
    isReal = () => true,
    settingOf = () => UNKNOWN,
  }: {
    /** Whether the code of a file runs: a test may replace it. */
    isReal?: (file: string) => boolean;
    /** What a function finds in `process.env` below a name. */
    settingOf?: (name: string) => Value;
  } = {}
) {
  let left = 0;
  const isHere = (n: ts.Node) => isReal(n.getSourceFile().fileName);
  /** The function that `e` names, when its own code runs. */
  const functionOf = (e: ts.Expression) => {
    const fn = functionBehind(e, sources);
    return fn && isHere(fn) ? fn : undefined;
  };

  /** The part `name` of an object. */
  function partOf(whole: Value, name: string): Value {
    if (name === 'length' && typeof whole === 'string') return whole.length;
    if (name === 'length' && isList(whole)) return whole.items.length;
    if (!isMade(whole)) return UNKNOWN;
    const { properties } = whole.object;
    if (!properties.every((p) => p.name && !ts.isComputedPropertyName(p.name)))
      return UNKNOWN;
    const own = properties.find((p) => keyOf(p.name!) === name);
    if (!own) return undefined;
    if (ts.isShorthandPropertyAssignment(own))
      return named(own.name, whole.scope);
    return ts.isPropertyAssignment(own)
      ? read(own.initializer, whole.scope)
      : UNKNOWN;
  }

  /** The value of a variable before a pattern takes a part of it. */
  function heldBy(id: ts.Identifier, at: ts.BindingName, scope: Scope): Value {
    const { read: reads, values } = historyAt(id);
    if (areMoved(reads)) return UNKNOWN;
    const isMade = !scope.has(at) && ts.isVariableDeclaration(at.parent);
    const first = isMade ? at.parent.initializer : undefined;
    const sets = values.filter((v) => v !== first);
    if (sets.length > 0) {
      // `text = text.trim();`, one line at the top of the function
      const line = sets[0].parent.parent;
      const isLine =
        sets.length === 1 &&
        ts.isExpressionStatement(line) &&
        line.getText().startsWith(`${id.text} =`) &&
        line.parent.parent === at.parent.parent;
      if (!isLine) return UNKNOWN;
      if (line.end <= id.pos) return read(sets[0], scope);
    }
    if (first) return read(first, scope);
    return scope.has(at) ? scope.get(at) : UNKNOWN;
  }
  function named(id: ts.Identifier, scope: Scope): Value {
    if (id.text === 'undefined') return undefined;
    const at = writtenAt(id);
    if (!at) {
      const from = importedAs({ id, sources });
      const isRead = from && ts.isExpression(from) && isHere(from);
      const value = isRead ? read(from, NOTHING) : UNKNOWN;
      return isMade(value) ? UNKNOWN : value;
    }
    const whole = heldBy(id, at, scope);
    // Each file that gets an object may change it.
    if (isMade(whole) && givenOut(id.getSourceFile()).has(id.text))
      return UNKNOWN;
    // `const cases = []; cases.push(…)`
    const isFilled = filledIn(id.getSourceFile()).has(id.text) || isChanged(id);
    if (isFilled && !isPlain(whole)) return UNKNOWN;
    if (ts.isIdentifier(at) || whole === UNKNOWN) return whole;
    const part = at.elements.find(
      (e) => ts.isBindingElement(e) && e.name.getText() === id.text
    ) as ts.BindingElement | undefined;
    if (!part || part.dotDotDotToken || !ts.isObjectBindingPattern(at))
      return UNKNOWN;
    const value = partOf(whole, keyOf(part.propertyName ?? part.name));
    return value === undefined && part.initializer
      ? read(part.initializer, scope)
      : value;
  }

  /** What a function that only gives one value back gives for these. */
  function applied(f: ts.Expression, given: Value[], scope: Scope): Value {
    if (f.getText() === 'Boolean') return holds(given[0]) ?? UNKNOWN;
    const fn = functionOf(f);
    const back = onlyReturnOf(fn);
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
    if (f.getText() === 'Array.isArray') {
      const [list] = given();
      return list === UNKNOWN ? UNKNOWN : isList(list);
    }
    const on = read(f.expression, scope);
    if (isNone(on) && ts.isOptionalChain(x)) return undefined;
    if (typeof on === 'string') return askedOf(on, name, given()[0]);
    if (!isList(on) || on.items.length > 0) return UNKNOWN;
    // Of a list with nothing in it
    if (/^(?:map|flatMap|filter|slice)$/.test(name)) return on;
    return name === 'some' ? false : name === 'every' || UNKNOWN;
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
    return isPlain(a) && isPlain(b) && COMPARED[by]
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
    if (ts.isObjectLiteralExpression(x)) return { object: x, scope };
    if (ts.isArrayLiteralExpression(x))
      return x.elements.some(ts.isSpreadElement)
        ? UNKNOWN
        : { items: x.elements.map((item) => read(item, scope)) };
    if (ts.isIdentifier(x)) return named(x, scope);
    if (ts.isPrefixUnaryExpression(x)) {
      const v = holds(read(x.operand, scope));
      const isNot = x.operator === ts.SyntaxKind.ExclamationToken;
      return isNot && v !== undefined ? !v : UNKNOWN;
    }
    if (ts.isTypeOfExpression(x)) {
      const v = read(x.expression, scope);
      return v === UNKNOWN ? UNKNOWN : isPlain(v) ? typeof v : 'object';
    }
    if (ts.isConditionalExpression(x)) {
      const v = holds(read(x.condition, scope));
      if (v === undefined) return UNKNOWN;
      return read(v ? x.whenTrue : x.whenFalse, scope);
    }
    if (ts.isBinaryExpression(x)) return either(x, scope);
    if (ts.isPropertyAccessExpression(x)) {
      if (x.expression.getText() === 'process.env') {
        const { text: name } = x.name;
        // A test sets its own after the code is loaded, its runner before.
        const isSet = name === 'NODE_ENV' || !!enclosingFunction(x);
        return isSet ? settingOf(name) : UNKNOWN;
      }
      const on = read(x.expression, scope);
      if (isNone(on)) return ts.isOptionalChain(x) ? undefined : UNKNOWN;
      return partOf(on, x.name.text);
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
    /** With `part`, the value of that part of an object. */
    valueOf: (e: ts.Expression, scope: Scope, part?: string): Value => {
      left = MAX_READ;
      const whole = read(e, scope);
      return part ? partOf(whole, part) : whole;
    },
    bound: (at: Parameters<typeof bound>[0]): Scope => {
      left = MAX_READ;
      return bound(at);
    },
  };
}
