import { importsOf, parseSource } from '../ast';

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
    expect(importsOf(sf)).toEqual([
      {
        specifier: 'ai',
        named: [
          { imported: 'generateText', local: 'gt' },
          { imported: 'embed', local: 'embed' },
        ],
        namespace: null,
      },
      { specifier: 'ai', named: [], namespace: 'sdk' },
      { specifier: './x', named: [], namespace: null },
      { specifier: './lazy', named: [], namespace: null },
    ]);
  });
});
