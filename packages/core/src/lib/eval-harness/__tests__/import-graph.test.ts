import { resolveImport } from '../import-graph';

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
