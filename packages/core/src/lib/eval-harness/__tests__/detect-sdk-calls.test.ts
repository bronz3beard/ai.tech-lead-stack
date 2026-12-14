import { parseSource } from '../ast';
import { detectSdkCalls } from '../detect-sdk-calls';

const detect = (...lines: string[]) =>
  detectSdkCalls(parseSource({ path: 'src/a.ts', text: lines.join('\n') })).map(
    (t) => ({ ...t, call: undefined })
  );

describe('detectSdkCalls', () => {
  it('classes a multi-line call with tools and output as tool-use with a schema', () => {
    const [t] = detect(
      "import { generateText } from 'ai';",
      'await generateText({',
      '  model,',
      '  tools: { search },',
      '  output: Output.object({ schema }),',
      '  maxOutputTokens: 500,',
      '});'
    );
    expect(t).toMatchObject({
      line: 2,
      class: 'tool-use',
      usesTools: true,
      usesSchema: true,
      hasOutputCap: true,
    });
  });

  it.each([
    ['generateText, plain', 'generateText({ model })', 'text-generation'],
    ['generateText + output', 'generateText({ output })', 'structured-output'],
    ['generateObject', 'generateObject({ schema })', 'structured-output'],
    ['streamObject', 'streamObject({})', 'structured-output'],
    ['embedMany', 'embedMany({ values })', 'embedding'],
  ])('classes %s', (_label, call, expected) => {
    const fns = 'generateText, generateObject, streamObject, embedMany';
    const [t] = detect(`import { ${fns} } from 'ai';`, call);
    expect(t.class).toBe(expected);
  });
  it('finds calls through a namespace import and an import alias', () => {
    const found = detect(
      "import * as ai from 'ai';",
      "import { streamText as st } from 'ai';",
      "ai.generateText({ model: 'gpt-5' });",
      'st({});'
    ).map((t) => [t.id, t.line]);
    expect(found).toEqual([
      ['src/a.ts#generateText:1', 3],
      ['src/a.ts#streamText:1', 4],
    ]);
  });

  it('numbers each callee in source order', () => {
    const ids = detect(
      "import { generateText, streamText } from 'ai';",
      'generateText({}); streamText({}); generateText({});'
    ).map((t) => t.id);
    expect(ids).toEqual([
      'src/a.ts#generateText:1',
      'src/a.ts#streamText:1',
      'src/a.ts#generateText:2',
    ]);
  });

  it.each([
    ['a call not imported from ai', "import { generateText } from './x';"],
    // pinned miss (detector limits): `./wrap` re-exports generateText as gen
    ['a re-exported alias', "import { gen as generateText } from './wrap';"],
  ])('ignores %s', (_label, imp) => {
    expect(detect(imp, 'generateText({});')).toEqual([]);
  });
});
