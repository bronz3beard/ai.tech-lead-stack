import { parseSource } from '../ast';
import {
  importersOf,
  importGraph,
  reaches,
  resolveImport,
} from '../import-graph';

const files = new Set([
  'src/a.ts',
  'src/handlers/run.ts',
  'src/handlers/index.ts',
  'src/lib/util.mjs',
  'src/view.tsx',
]);

describe('resolveImport', () => {
  it.each([
    [
      'a .js specifier to a .ts file',
      './handlers/run.js',
      'src/handlers/run.ts',
    ],
    ['an extensionless specifier', './view', 'src/view.tsx'],
    ['an exact file', './lib/util.mjs', 'src/lib/util.mjs'],
    ['a folder with an index file', './handlers', 'src/handlers/index.ts'],
    ['a parent folder', '../src/a', 'src/a.ts'],
  ])('resolves %s', (_label, specifier, expected) => {
    expect(resolveImport({ from: 'src/a.ts', specifier, files })).toBe(
      expected
    );
  });

  it.each([
    ['a bare specifier', 'zod'],
    ['a missing file', './nope'],
    ['a path above the root', '../../x'],
  ])('gives null for %s', (_label, specifier) => {
    expect(resolveImport({ from: 'src/a.ts', specifier, files })).toBeNull();
  });
});

describe('importGraph and reaches', () => {
  const graph = importGraph(
    [
      ['test/a.test.ts', "import { run } from '../src/run.js';"],
      ['src/run.ts', "import x from './mid';\nimport z from 'zod';"],
      ['src/mid.ts', "export * from './deep';\nimport('./run');"],
      ['src/deep.ts', "import './mid';"],
      ['src/alone.ts', ''],
    ].map(([path, text]) => parseSource({ path, text }))
  );

  it('maps each file to the scanned files it imports, bare specifiers ignored', () => {
    expect(graph.get('src/run.ts')).toEqual(['src/mid.ts']);
  });

  it('leaves out a file that only gives types', () => {
    const text = `import type { A } from './a';
import { type B } from './b';
export type { C } from './c';
import { type D, d } from './d';`;
    const sources = ['a', 'b', 'c', 'd'].map((n) =>
      parseSource({ path: `src/${n}.ts`, text: '' })
    );
    const all = [...sources, parseSource({ path: 'src/x.ts', text })];
    expect(importGraph(all).get('src/x.ts')).toEqual(['src/d.ts']);
  });

  it('gives the files that import a file directly, without tests', () => {
    expect(importersOf(graph)).toEqual(
      new Map([
        ['src/mid.ts', ['src/run.ts', 'src/deep.ts']],
        ['src/deep.ts', ['src/mid.ts']],
        ['src/run.ts', ['src/mid.ts']],
      ])
    );
  });

  it('reaches a file two hops away through a .js specifier', () => {
    expect(reaches({ graph, from: 'test/a.test.ts', to: 'src/deep.ts' })).toBe(
      true
    );
  });

  it('is safe on a cycle and false when nothing leads there', () => {
    expect(reaches({ graph, from: 'src/deep.ts', to: 'src/alone.ts' })).toBe(
      false
    );
    expect(reaches({ graph, from: 'src/deep.ts', to: 'src/run.ts' })).toBe(
      true
    );
  });

  it('does not count a file as reaching itself', () => {
    expect(reaches({ graph, from: 'src/alone.ts', to: 'src/alone.ts' })).toBe(
      false
    );
  });
});
