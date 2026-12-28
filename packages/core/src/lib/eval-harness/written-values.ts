/**
 * What an expression may stand for, as the code writes it out: the text of a
 * const, each text of a list that is gone through, each value of a table.
 * TypeScript AST only, pure.
 */
import ts from 'typescript';

import { unwrap } from './ast';
import { functionBehind, returnsOf } from './callees';
import { argumentsFor, itemsBehind } from './callers';
import { fieldValuesOf } from './class-fields';
import { bindingOf, literalText } from './classify-provider';
import { optionAt } from './options';
import { importedAs, namespaceValue, type Sources } from './trace-client';
import { historyOf, writtenAt } from './variables';

/** A text, a list or a table that is written out; null for anything else. */
type Value =
  string | ts.ArrayLiteralExpression | ts.ObjectLiteralExpression | null;

/** So many expressions are read for one question. */
const MAX_READ = 300;
/** They give a list with the same items, or fewer. */
const SAME_ITEMS = /^(?:slice|filter|concat|sort|toSorted|reverse|toReversed)$/;
/** They give one item of a list. */
const ONE_ITEM = /^(?:find|findLast|at|pop|shift)$/;

/** What `name` is in a table that is written out. */
const partOf = (table: ts.ObjectLiteralExpression, name: string) =>
  optionAt(table, name);

/** The method and its object in `list.filter(…)`. */
function methodOf(e: ts.Expression) {
  const f = ts.isCallExpression(e) ? unwrap(e.expression) : e;
  return ts.isCallExpression(e) && ts.isPropertyAccessExpression(f)
    ? { on: f.expression, name: f.name.text, given: e.arguments[0] }
    : undefined;
}

export function writtenValues(sources: Sources) {
  let left = MAX_READ;
  /** Every list that was read. */
  const lists = new Set<ts.ArrayLiteralExpression>();
  /** Every call that gave a parameter its value. */
  const calls = new Set<ts.CallExpression>();

  /** What `id` gets where it is declared, before a pattern takes a part. */
  function given(id: ts.Identifier): Value[] {
    const own = bindingOf(id);
    if (own) return valuesOf(own);
    if (own === undefined) {
      const from = importedAs({ id, sources });
      return from && ts.isExpression(from) ? valuesOf(from) : [null];
    }
    const list = itemsBehind(id);
    if (list) return itemsOf(list);
    const at = writtenAt(id)?.parent;
    if (at && ts.isParameter(at)) {
      const all = argumentsFor(id, sources).flatMap(({ at: call, e }) => {
        calls.add(call);
        if (!e) return [null];
        // `AGENTS.map(ask)` gives `ask` each item of the list.
        const isDirect = functionBehind(call.expression, sources) === at.parent;
        return isDirect ? valuesOf(e) : itemsOf(e);
      });
      const usual = at.initializer ? valuesOf(at.initializer) : [];
      return all.length || usual.length ? [...all, ...usual] : [null];
    }
    const values = historyOf(id).values.flatMap(valuesOf);
    return values.length ? values : [null];
  }

  /** The same, and the part that a pattern takes: `({ bin }) => …`. */
  function named(id: ts.Identifier): Value[] {
    const pattern = writtenAt(id);
    const whole = given(id);
    if (!pattern || ts.isIdentifier(pattern)) return whole;
    const index = pattern.elements.findIndex(
      (e) =>
        ts.isBindingElement(e) &&
        ts.isIdentifier(e.name) &&
        e.name.text === id.text
    );
    const element = pattern.elements[index] as ts.BindingElement | undefined;
    if (!element || element.dotDotDotToken) return [null];
    const usual = element.initializer ? valuesOf(element.initializer) : [];
    const key = element.propertyName ?? element.name;
    return [
      ...whole.flatMap((v): Value[] => {
        if (v === null || typeof v === 'string') return [v];
        const part = ts.isArrayLiteralExpression(v)
          ? itemOf(v, index)
          : ts.isIdentifier(key) && partOf(v, key.text);
        return part ? valuesOf(part) : [null];
      }),
      ...usual,
    ];
  }

  function itemOf(list: ts.ArrayLiteralExpression, index: number) {
    lists.add(list);
    const before = list.elements.slice(0, index + 1);
    return before.some(ts.isSpreadElement) ? undefined : before[index];
  }

  /** `table.name`, `list[0]`, `table[key]`. */
  function accessed(
    x: ts.PropertyAccessExpression | ts.ElementAccessExpression
  ): Value[] {
    if (ts.isPropertyAccessExpression(x)) {
      if (x.expression.kind === ts.SyntaxKind.ThisKeyword) {
        const all = fieldValuesOf(x).flatMap(valuesOf);
        return all.length ? all : [null];
      }
      const whole =
        ts.isIdentifier(x.expression) &&
        namespaceValue(x.expression, x.name.text, sources);
      if (whole) return valuesOf(whole);
    }
    const key = ts.isPropertyAccessExpression(x)
      ? x.name.text
      : literalText(x.argumentExpression);
    const index =
      ts.isElementAccessExpression(x) &&
      ts.isNumericLiteral(x.argumentExpression)
        ? Number(x.argumentExpression.text)
        : null;
    return valuesOf(x.expression).flatMap((v): Value[] => {
      if (v === null || typeof v === 'string') return [null];
      if (ts.isArrayLiteralExpression(v)) {
        if (index === null) return key === null ? itemsIn(v) : [null];
        const item = itemOf(v, index);
        return item ? valuesOf(item) : [null];
      }
      if (key === null)
        return v.properties.flatMap((p) =>
          ts.isPropertyAssignment(p) ? valuesOf(p.initializer) : [null]
        );
      const part = partOf(v, key);
      return part ? valuesOf(part) : [null];
    });
  }

  function valuesOf(e: ts.Expression): Value[] {
    if (left-- <= 0) return [null];
    const x = unwrap(e);
    const text = literalText(x);
    if (text !== null) return [text];
    if (ts.isArrayLiteralExpression(x) || ts.isObjectLiteralExpression(x))
      return [x];
    if (ts.isConditionalExpression(x))
      return [...valuesOf(x.whenTrue), ...valuesOf(x.whenFalse)];
    if (
      ts.isBinaryExpression(x) &&
      /^(?:\?\?|\|\|)$/.test(x.operatorToken.getText())
    )
      return [...valuesOf(x.left), ...valuesOf(x.right)];
    if (ts.isIdentifier(x)) return named(x);
    if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x))
      return accessed(x);
    const method = methodOf(x);
    if (method && ONE_ITEM.test(method.name)) return itemsOf(method.on);
    const fn = ts.isCallExpression(x) && functionBehind(x.expression, sources);
    return fn ? returnsOf(fn).flatMap(valuesOf) : [null];
  }

  const itemsIn = (list: ts.ArrayLiteralExpression): Value[] => {
    lists.add(list);
    return list.elements.flatMap((e) =>
      ts.isSpreadElement(e) ? itemsOf(e.expression) : valuesOf(e)
    );
  };

  /** The items of a list. */
  function itemsOf(e: ts.Expression): Value[] {
    if (left-- <= 0) return [null];
    const x = unwrap(e);
    if (ts.isArrayLiteralExpression(x)) return itemsIn(x);
    const method = methodOf(x);
    if (method && SAME_ITEMS.test(method.name)) return itemsOf(method.on);
    if (method?.given && method.on.getText() === 'Object') {
      const tables = valuesOf(method.given);
      return tables.flatMap((v): Value[] => {
        if (!v || typeof v === 'string' || !ts.isObjectLiteralExpression(v))
          return [null];
        return v.properties.flatMap((p) => {
          if (method.name === 'keys' && p.name)
            return [ts.isComputedPropertyName(p.name) ? null : p.name.text];
          return method.name === 'values' && ts.isPropertyAssignment(p)
            ? valuesOf(p.initializer)
            : [null];
        });
      });
    }
    return valuesOf(x).flatMap((v) =>
      v && typeof v !== 'string' && ts.isArrayLiteralExpression(v)
        ? itemsIn(v)
        : [null]
    );
  }

  return { valuesOf, itemsOf, lists, calls };
}
