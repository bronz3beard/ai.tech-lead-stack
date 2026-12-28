import ts from 'typescript';

import { parseSource } from '../ast';
import { UNKNOWN, valuesGiven } from '../given-values';
import { timeOf } from './fixtures/time-of';

/** What the function in `code` gives back when it gets `given`. */
const valueFor = (code: string, given: string) => {
  const sf = parseSource({
    path: 'a.ts',
    text: `${code}\nconst given = [${given}];\n`,
  });
  const { valueOf, bound } = valuesGiven(new Map([['a.ts', sf]]));
  const [st, last] = [sf.statements.at(-2)!, sf.statements.at(-1)!];
  const { initializer } = (last as ts.VariableStatement).declarationList
    .declarations[0];
  const scope = new Map();
  const fn = st as ts.FunctionDeclaration;
  const list = (initializer as ts.ArrayLiteralExpression).elements;
  const inside = bound({
    fn,
    given: list.map((e) => valueOf(e, scope)),
    scope,
  });
  const back = fn.body!.statements.at(-1) as ts.ReturnStatement;
  return valueOf(back.expression!, inside);
};
const of = (expression: string) => `function f(x, y) { return ${expression}; }`;

describe('what an expression gives', () => {
  it.each<[string, string, unknown]>([
    ['!x', "''", true],
    ['!x.trim()', "' '", true],
    ['!x?.trim()', 'undefined', true],
    ['!(x ?? "").trim()', 'null', true],
    ['x.length < 3', "'ab'", true],
    ['x.length > 8000', "'a'.repeat(9000)", true],
    ['x === ""', "'a'", false],
    ['x == null', '', true],
    ["typeof x !== 'string' || x === ''", "'a'", false],
    ["typeof x === 'object'", '{}', true],
    ['x && y', "'', 'b'", ''],
    ['x || y', "'', 'b'", 'b'],
    ['x ? 1 : 2', '[]', 1],
    ['x.length', '[]', 0],
    ['x.length', "['', 'a']", 2],
    ['Array.isArray(x)', '[]', true],
    ['x.filter(Boolean).length === 0', '[]', true],
    ['x.text', "{ text: 'a' }", 'a'],
    ['x.text', '{}', undefined],
    ['x.text', `{ "text": 'a' }`, 'a'],
    ["x.startsWith('/')", "'/help'", true],
    ['x.some((t) => t)', '[]', false],
    ['x.every((t) => t)', '[]', true],
    // One side is enough, whatever the other one gives.
    ['load() || x', "'a'", true],
    ['load() && x', "''", false],
  ])('%s for (%s)', (expression, given, wanted) => {
    expect(valueFor(of(expression), given)).toEqual(wanted);
  });

  it.each<[string, string, unknown]>([
    ['const m = 3;\nfunction f(x) { return x.length < m; }', "'ab'", true],
    ["function f(x = 'a') { return x; }", '', 'a'],
    ['function f({ q, n = 2 }) { return n; }', "{ q: '' }", 2],
    ['function f({ q: text }) { return text; }', "{ q: 'a' }", 'a'],
    ['const c = { on: false };\nfunction f(x) { return c.on; }', "'a'", false],
    ['export const c = 3;\nfunction f(x) { return c; }', "'a'", 3],
    ['function f(x) { const c = x.trim(); return c; }', "' '", ''],
    ['function f(x) { x = x.trim(); return x; }', "' '", ''],
    ["function f({ 'a-b': n }) { return n; }", "{ 'a-b': 2 }", 2],
    ['const none = (t) => !t;\nfunction f(x) { return none(x); }', "''", true],
    [
      'function none(t) { return !t; }\nfunction f(x) { return none(x); }',
      "''",
      true,
    ],
  ])('%s for (%s)', (code, given, wanted) => {
    expect(valueFor(code, given)).toEqual(wanted);
  });

  it.each([
    [of('x'), 'load()'],
    [of('x.length'), 'process.env.TEXT'],
    [of('x.at(0)'), "'ab'"],
    [of('x + y'), "'a', 'b'"],
    [of('/a+/.test(x)'), "'a'"],
    [of('x.repeat(1e9)'), "'a'"],
    [of('x.text'), '{ ...given }'],
    [of('x[0]'), "['a']"],
    [of('x.some((t) => t)'), "['a']"],
    [of('load() || x'), "''"],
    [of('load() && x'), "'a'"],
    [of('load() ?? x'), "'a'"],
    ['function f(...x) { return x; }', "'a'"],
    ["function f(x) { if (y) x = 'b'; return x; }", "'a'"],
    ['let y = 1;\nfunction g() { y = 2; }\nfunction f(x) { return y; }', "'a'"],
    ['let y = 1;\ny++;\nfunction f(x) { return y; }', "'a'"],
    ['let y;\nif (z) y = 1;\nfunction f(x) { return y; }', "'a'"],
    ["function f(x) { x.text = 'b'; return x.text; }", "{ text: 'a' }"],
    ['const all = [];\nall.push(1);\nfunction f(x) { return all; }', "'a'"],
    // A helper that does more than to give one value back
    ...[
      'if (t) return true; else return false;',
      'if (t) return true;',
      "switch (t) { case 'a': return true; default: return false; }",
      'try { new URL(t); return true; } catch { return false; }',
      'const is = !t; return is;',
      '{ return true; }',
    ].map((body): [string, string] => [
      `function is(t) { ${body} }\nfunction f(x) { return is(x); }`,
      "'a'",
    ]),
    // Another file may change an object that this one gives away.
    ...[
      'export const c = { on: false };',
      'const c = { on: false };\nexport { c };',
      'const c = { on: false };\nexport default c;',
      'const c = { on: false };\nmodule.exports = { c };',
    ].map((code): [string, string] => [
      `${code}\nfunction f(x) { return c.on; }`,
      "'a'",
    ]),
    ['const a = b;\nconst b = a;\nfunction f(x) { return a; }', "'a'"],
  ])('it is not known: %s for (%s)', (code, given) => {
    expect(valueFor(code, given)).toBe(UNKNOWN);
  });

  it('gives up on a text that grows for ever', () => {
    const names = Array.from({ length: 60 }, (_, i) => `a${i}`);
    const lines = names.map(
      (n, i) =>
        `const ${n} = ${names[i + 1] ?? "'x'"} || ${names[i + 1] ?? "'x'"};`
    );
    const code = `${lines.join('\n')}\nfunction f(x) { return !a0; }`;
    expect(timeOf(() => valueFor(code, "''"))).toBeLessThan(1000);
  });
});
