import { callsOf, importsOf, parseSource, pathsIn } from '../ast';

const sf = parseSource({
  path: 'src/a.ts',
  text: [
    "import { generateText as gt, embed } from 'ai';",
    "import * as sdk from 'ai';",
    "export { x } from './x';",
    'async function f() {',
    "  await import('./lazy');",
    '  await gt({',
    '    model,',
    "    prompt: 'hi',",
    '    ...rest,',
    '  });',
    '  sdk.streamText({ tools: {} });',
    '}',
  ].join('\n'),
});

describe('importsOf', () => {
  it('lists static imports, export-from and literal import()', () => {
    const none = { defaultName: null, typeOnly: false };
    expect(importsOf(sf)).toEqual([
      {
        ...none,
        specifier: 'ai',
        named: [
          { imported: 'generateText', local: 'gt' },
          { imported: 'embed', local: 'embed' },
        ],
        namespace: null,
      },
      { ...none, specifier: 'ai', named: [], namespace: 'sdk' },
      { ...none, specifier: './x', named: [], namespace: null },
      { ...none, specifier: './lazy', named: [], namespace: null },
    ]);
  });

  it.each([
    ["import OpenAI from 'openai';", 'OpenAI', false],
    ["import OpenAI, { type Uploadable } from 'openai';", 'OpenAI', false],
    ["import type OpenAI from 'openai';", 'OpenAI', true],
    ["import { type Message } from 'openai';", null, true],
    ["import { type Message, OpenAI } from 'openai';", null, false],
    ["export type { Message } from 'openai';", null, true],
    ["import 'openai';", null, false],
  ])('reads the default name and type-only use of %s', (text, name, only) => {
    const [ref] = importsOf(parseSource({ path: 'a.ts', text }));
    expect([ref.defaultName, ref.typeOnly]).toEqual([name, only]);
  });

  it.each([
    ["const a = require('x');", ['* a']],
    ["const { b, c: d } = require('x');", ['b', 'c as d']],
    ["const e = require('x').f;", ['f as e']],
    ["const g = require('x').default;", ['default as g']],
    // These name nothing as an import does.
    ["require('x')();", []],
    ["let a = require('x');", []],
    ["const a = wrap(require('x'));", []],
    ["const { b = 1 } = require('x');", []],
    ["const { b, ...rest } = require('x');", []],
    ["const { b } = require('x').c;", []],
    ["function f() { const a = require('x'); }", []],
  ])('reads what is named by %s', (text, names) => {
    const [ref, ...others] = importsOf(parseSource({ path: 'a.js', text }));
    expect([ref.specifier, others]).toEqual(['x', []]);
    expect(ref.defaultName).toBe(ref.namespace);
    expect([
      ...(ref.namespace ? [`* ${ref.namespace}`] : []),
      ...ref.named.map(({ imported, local }) =>
        imported === local ? local : `${imported} as ${local}`
      ),
    ]).toEqual(names);
  });
});

describe('callsOf', () => {
  it('gives callee, receiver, 1-based line and object-literal keys', () => {
    const calls = callsOf(sf).map(({ callee, receiver, line, keys }) => ({
      callee,
      receiver,
      line,
      keys,
    }));
    expect(calls).toEqual([
      { callee: 'gt', receiver: null, line: 6, keys: ['model', 'prompt'] },
      { callee: 'streamText', receiver: 'sdk', line: 11, keys: ['tools'] },
    ]);
  });
});

describe('pathsIn', () => {
  it.each([
    ["read('.ai/skills')", ['.ai/skills']],
    ["join(root, '.ai', 'skills')", ['.ai/skills']],
    ["join('.ai', x, 'skills')", ['.ai', 'skills']],
    ["join('a', join('b', 'c'), 'd', `e`)", ['d/e', 'a', 'b/c']],
    ["run('a', 'b')", ['a/b', 'a', 'b']],
    ["import { s } from './s'; export * from './t';", []],
    ["require('./s'); import('./t');", []],
    ["import text from './s.md?raw';", ['./s.md?raw']],
    ['read(`.ai/skills/${name}.md`)', ['.ai/skills/$.md']],
    ["read(`${root}/a/${b ?? 'c'}`)", ['$/a/$', 'c']],
    ["read('a', 'b.md', 'utf8')", ['a/b.md', 'a', 'b.md', 'utf8']],
    ['go(1, x)', []],
  ])('%s', (text, expected) => {
    expect(pathsIn(parseSource({ path: 'a.ts', text }))).toEqual(expected);
  });
});
