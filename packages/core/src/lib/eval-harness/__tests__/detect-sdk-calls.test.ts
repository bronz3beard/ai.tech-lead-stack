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
  // prettier-ignore
  it.each([
    ['an object with a schema', 'generateText({ output: Output.object({ schema: S }) })', 'structured-output', true],
    ['a list with an element schema', 'streamText({ output: Output.array({ element: S }) })', 'structured-output', true],
    ['a choice of fixed options', "generateText({ output: Output.choice({ options: ['a', 'b'] }) })", 'structured-output', true],
    ['a helper through the namespace', 'generateText({ output: ai.Output.object({ schema: S }) })', 'structured-output', true],
    ['an output held in a const', 'const o = Output.object({ schema: S });\ngenerateText({ output: o })', 'structured-output', true],
    ['one of two schemas', 'generateText({ output: q ? Output.object({ schema: S }) : Output.array({ element: S }) })', 'structured-output', true],
    ['an object with a schema before a spread', 'generateText({ output: Output.object({ schema: S }), ...o })', 'structured-output', true],
    ['generateObject with a schema before a spread', 'generateObject({ schema: S, ...o })', 'structured-output', true],
    ['JSON of any shape', 'generateText({ output: Output.json() })', 'structured-output', false],
    ['named JSON of any shape', "generateText({ output: Output.json({ name: 'x' }) })", 'structured-output', false],
    ['JSON of any shape held in a const', 'const o = Output.json();\ngenerateText({ output: o })', 'structured-output', false],
    ['a schema or JSON of any shape', 'generateText({ output: q ? Output.object({ schema: S }) : Output.json() })', 'structured-output', false],
    ['an object without its schema', "generateText({ output: Output.object({ name: 'x' }) })", 'structured-output', false],
    ['an output that names itself', 'const o = q ? o : o;\ngenerateText({ output: o })', 'structured-output', false],
    ['an output passed in', 'generateText({ output })', 'structured-output', false],
    ['tools and JSON of any shape', 'generateText({ tools: { a }, output: Output.json() })', 'tool-use', false],
    ['plain text', 'generateText({ output: Output.text() })', 'text-generation', false],
    ['no output', 'generateText({ output: undefined })', 'text-generation', false],
    ['generateObject with a schema', 'generateObject({ ...o, schema: S })', 'structured-output', true],
    ['generateObject, a list', "generateObject({ output: 'array', schema: S })", 'structured-output', true],
    ['generateObject, fixed values', "generateObject({ output: 'enum', enum: ['a', 'b'] })", 'structured-output', true],
    ['generateObject without a schema', "generateObject({ output: 'no-schema' })", 'structured-output', false],
    ['streamObject, options passed in', 'streamObject(options)', 'structured-output', false],
  ])('reads %s', (_label, code, expected, usesSchema) => {
    const [t] = detect(
      "import * as ai from 'ai';",
      "import { generateObject, generateText, Output, streamObject, streamText } from 'ai';",
      code
    );
    expect(t).toMatchObject({ class: expected, usesSchema });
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
