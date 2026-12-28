import { parseSource } from '../ast';
import { detectSdkCalls } from '../detect-sdk-calls';
import { detectSafeguards } from '../detect-safeguards';
import { SCHEMAS } from './fixtures/inputs';

/** Safeguards of the file's first model call. */
const safeguards = (...lines: string[]) => {
  const sf = parseSource({
    path: 'src/a.ts',
    text: [
      "import { generateObject, generateText, streamText } from 'ai';",
      ...lines,
      SCHEMAS,
    ].join('\n'),
  });
  return detectSafeguards({ sf, call: detectSdkCalls(sf)[0].call });
};

describe('detectSafeguards: retry by repair key or wrapper', () => {
  it('finds none on a plain call', () => {
    expect(safeguards('await generateText({ prompt });')).toEqual({
      hasRetry: false,
      hasContextBudget: false,
      safeguardEvidence: [],
    });
  });

  it.each([
    [
      'experimental_repairText',
      'generateText({ experimental_repairText: fix });',
      2,
    ],
    [
      'experimental_repairToolCall',
      'generateText({ experimental_repairToolCall });',
      2,
    ],
    // The current names of the same two options.
    ['repairToolCall', 'generateText({ tools, repairToolCall: fix });', 2],
    ['repairToolCall', 'streamText({ tools, repairToolCall: fix });', 2],
    ['repairText', 'generateObject({ schema, repairText: fix });', 2],
    ['pRetry', 'await pRetry(', '  () => generateText({}),', ');', 2],
    [
      'withRetry',
      'await client.withRetry(async () => {',
      '  return generateText({});',
      '});',
      2,
    ],
  ])('finds retry by %s', (form, ...rest) => {
    const line = rest.at(-1) as number;
    expect(safeguards(...(rest.slice(0, -1) as string[]))).toMatchObject({
      hasRetry: true,
      safeguardEvidence: [{ safeguard: 'retry', form, line }],
    });
  });

  it('ignores a call merely next to a retry wrapper', () => {
    expect(
      safeguards('await pRetry(() => other());', 'await generateText({});')
        .hasRetry
    ).toBe(false);
  });
});

describe('detectSafeguards: retry by loop', () => {
  const retry = (...lines: string[]) => {
    const { hasRetry, safeguardEvidence } = safeguards(...lines);
    return [hasRetry, safeguardEvidence.map((e) => `${e.form}@${e.line}`)];
  };

  it.each([
    [
      'a try in the loop around the call',
      [
        'for (let i = 0; i < 2; i++) {',
        '  try {',
        '    return await generateText({});',
        '  } catch {}',
        '}',
      ],
      'loop-try@3',
    ],
    [
      'a parse of the result',
      [
        'while (true) {',
        '  const r = await generateText({});',
        '  const ok = Schema.safeParse(r.output); if (ok.success) break;',
        '}',
      ],
      'loop-parse@4',
    ],
    [
      'a parse of a destructured result',
      [
        'do {',
        '  const { output } = await generateText({});',
        '  if (Schema.safeParse(output).success) return output;',
        '} while (again);',
      ],
      'loop-parse@4',
    ],
  ])('finds %s', (_label, lines, form) => {
    expect(retry(...lines)).toEqual([true, [form]]);
  });

  it('marks a loop that a failure ends, or a success does not', () => {
    const parse = 'const { output } = await generateText({});';
    for (const loop of [
      `do { ${parse} Schema.parse(output); } while (again);`,
      `for (const f of files) { ${parse} out.push(Schema.safeParse(output)); }`,
    ])
      expect(safeguards(loop)).toMatchObject({
        hasRetry: false,
        safeguardEvidence: [{ form: 'loop-parse', isPart: true }],
      });
  });

  it.each([
    [
      'a parse of another value, the call outside any try',
      [
        'for (const f of files) {',
        '  const c = JSON.parse(configText);',
        '  await generateText({});',
        '}',
      ],
    ],
    [
      'a try in the loop that does not contain the call',
      [
        'for (const f of files) {',
        '  try { x(); } catch {}',
        '  await generateText({});',
        '}',
      ],
    ],
    [
      'a try without a loop',
      ['try {', '  await generateText({});', '} catch {}'],
    ],
    [
      'a loop outside the enclosing function',
      [
        'for (const f of files) {',
        '  const g = async () => { try { await generateText({}); } catch {} };',
        '}',
      ],
    ],
    [
      'a parse inside a callback defined in the loop',
      [
        'while (more) {',
        '  const r = await generateText({});',
        '  later(() => Schema.parse(r));',
        '}',
      ],
    ],
  ])('does not count %s', (_label, lines) => {
    expect(retry(...lines)).toEqual([false, []]);
  });
});

describe('detectSafeguards: context budget', () => {
  const budget = (...lines: string[]): [boolean, string[]] => {
    const { hasContextBudget, safeguardEvidence } = safeguards(...lines);
    const forms = safeguardEvidence
      .filter((e) => e.safeguard === 'context-budget')
      .map((e) => `${e.form}@${e.line}${e.isPart ? ', a part' : ''}`);
    return [hasContextBudget, forms];
  };

  it.each([
    [
      'providerOptions.ollama.num_ctx',
      ['generateText({ providerOptions: { ollama: { num_ctx: 8192 } } });'],
      'num_ctx@2',
    ],
    [
      'a budget const used as the prompt',
      [
        'async function f(x) {',
        '  const p = truncateToTokens(x, 4000);',
        '  return generateText({ prompt: p });',
        '}',
      ],
      'truncateToTokens@3',
    ],
    [
      'a budget const outside any function',
      ['const p = capJson(x);', 'generateText({ prompt: p });'],
      'capJson@2',
    ],
    [
      'a budget const outside the function of the call',
      ['const p = capJson(x);', 'const f = () => generateText({ prompt: p });'],
      'capJson@2',
    ],
    [
      'an awaited budget const inside the messages',
      [
        'async () => {',
        '  const m = await trimToBudget(history);',
        "  generateText({ messages: [...m, { role: 'user', content: 'Go on.' }] });",
        '};',
      ],
      'trimToBudget@3',
    ],
    [
      'a budget const spread into the call',
      [
        'function f(x) {',
        '  const o = fitToContext({ prompt: x });',
        '  return generateText({ model, ...o });',
        '}',
      ],
      'fitToContext@3',
    ],
    [
      'a budget const made outside the retry callback of the call',
      [
        'function f(x) {',
        '  const o = fitToContext({ prompt: x });',
        '  return withRetry(async () => generateText({ model, ...o }));',
        '}',
      ],
      'fitToContext@3',
    ],
    [
      'a spread after the raw prompt',
      [
        'function f(x) {',
        '  const o = fitToContext({ prompt: x });',
        '  return generateText({ prompt: x, ...o, model });',
        '}',
      ],
      'fitToContext@3',
    ],
    [
      'a spread before a short system text',
      [
        'function f(x) {',
        '  const o = fitToContext({ prompt: x });',
        "  return generateText({ ...o, system: 'Be short.' });",
        '}',
      ],
      'fitToContext@3',
    ],
    [
      'a spread of the limited messages, given again',
      [
        'function f(x) {',
        '  const o = fitToContext({ messages: x });',
        '  return generateText({ ...o, messages: o.messages });',
        '}',
      ],
      'fitToContext@3',
    ],
    [
      'a limit written in the call, outside any function',
      ['generateText({ model, prompt: truncateToTokens(q, 9) });'],
      'truncateToTokens@2',
    ],
    [
      'an awaited limit of a helper object inside the messages',
      [
        'const f = async (q) => generateText({',
        "  messages: [{ role: 'user', content: await tokens.truncate(q, 9) }],",
        '});',
      ],
      'truncate@3',
    ],
    [
      'a limit spread into the call after the raw prompt',
      ['generateText({ prompt: q, ...truncate({ prompt: q }) });'],
      'truncate@2',
    ],
    [
      'a limit in the options a function around the call made',
      [
        'function f(q) {',
        '  const options = { model, prompt: capJson(q) };',
        '  return withRetry(() => generateText(options));',
        '}',
      ],
      'capJson@3',
    ],
    [
      'a limit on the text of an embedding',
      [
        "import { embed } from 'ai';",
        'embed({ model, value: fitToContext(q, 9) });',
      ],
      'fitToContext@3',
    ],
    [
      'a limit on the list of texts of many embeddings',
      [
        "import { embedMany } from 'ai';",
        'embedMany({ model, values: fitToContext(all, 9) });',
      ],
      'fitToContext@3',
    ],
  ])('finds %s', (_label, lines, form) => {
    expect(budget(...lines)).toEqual([true, [form]]);
  });

  it.each([
    ['another value in the template', 'prompt: `${capJson(x)} ${y}`'],
    ['another value after a plus', "prompt: capJson(x) + '\\n' + y"],
    ['another message', 'messages: [...capJson(x), y]'],
    ['the raw value in the other branch', 'prompt: z ? capJson(x) : x'],
    ['the raw value as a fallback', 'prompt: capJson(x) ?? x'],
    ['another argument', 'prompt: build(capJson(x), y)'],
    ['a text it is added to', 'messages: y.concat(capJson(x))'],
    ['a second input', 'prompt: capJson(x), messages: y'],
    ['a class', 'prompt: new Prompt(capJson(x))'],
    [
      'a spread in one branch',
      '...(z ? capJson({ prompt: x }) : { prompt: x })',
    ],
    ['a cut by a count', 'prompt: x.slice(0, room(countTokens(x)))'],
  ])('cannot tell a limit beside %s', (_label, input) => {
    const [has, [form]] = budget(`generateText({ model, ${input} });`);
    expect([has, form]).toEqual([
      false,
      expect.stringMatching(/^(?:capJson|countTokens)@2, a part$/),
    ]);
  });

  it('reads a long chain of variables in little time', () => {
    const chain = Array.from(
      { length: 4000 },
      (_, i) => `const a${i + 1} = [...a${i}, 'x'];`
    );
    const { user } = process.cpuUsage();
    const found = budget(
      `const a0 = [capJson(x)]; ${chain.join(' ')} generateText({ messages: a4000 });`
    );
    // The calls before are read too, so this is more than the search itself.
    expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
    expect(found).toEqual([true, ['capJson@2']]);
  });

  it.each([
    ['a literal const', "const T = 'Sum up:';", 'prompt: `${T} ${capJson(x)}`'],
    [
      'a call that takes nothing else',
      '',
      'prompt: JSON.stringify(capJson(x))',
    ],
    [
      'a method of the limited text',
      '',
      "prompt: capJson(x).replace('a', 'b')",
    ],
    ['a function of a package', '', 'messages: convert(capJson(x))'],
    ['each branch limited', '', "prompt: z ? capJson(x) : capJson(y, 'z')"],
    ['a limit that is skipped', '', 'prompt: z && capJson(x)'],
    ['the name of its argument', '', '...capJson({ input: read(x), modelId })'],
    [
      'the name of its argument, written out',
      '',
      '...capJson({ input: { system: y, prompt: x }, modelId })',
    ],
    ['a written system text', '', "system: 'Be brief.', prompt: capJson(x)"],
    [
      'a written system message',
      '',
      "messages: [{ role: 'system', content: 'Be brief.' }, { role: m.role, content: capJson(x) }]",
    ],
  ])('finds a limit beside %s', (_label, head, input) => {
    const [has, forms] = budget(`${head} generateText({ model, ${input} });`);
    expect([has, forms]).toEqual([true, ['capJson@2']]);
  });

  it.each([
    [
      'a limit in a callback, which is one on each part of the prompt',
      ['generateText({ prompt: all.map((p) => capJson(p)).join() });'],
    ],
    [
      'maxOutputTokens alone',
      ['generateText({ maxOutputTokens: 500, prompt });'],
    ],
    [
      'a budget const not used in the call',
      ['const p = truncateToTokens(x);', 'generateText({ prompt: raw });'],
    ],
    [
      'a budget const in another function',
      [
        'function g() { const p = capJson(x); }',
        'generateText({ prompt: p });',
      ],
    ],
    [
      'a property named like the budget const',
      [
        'function f() {',
        '  const p = capJson(x);',
        '  generateText({ prompt: other.p });',
        '}',
      ],
    ],
    ...['prompt: x', 'prompt', "'prompt': x", 'messages: [x]'].map(
      (later): [string, string[]] => [
        `a spread before the raw input (${later})`,
        [
          'function f(x) {',
          '  const o = fitToContext({ prompt: x });',
          `  return generateText({ model, ...o, ${later} });`,
          '}',
        ],
      ]
    ),
    [
      'a spread of a limited system text before the raw one',
      [
        'function f(x) {',
        '  const o = fitToContext({ system: x });',
        '  return generateText({ prompt, ...o, system: x });',
        '}',
      ],
    ],
    [
      'a spread of options that no budget function made',
      [
        'function f(o) {',
        '  const p = capJson(o);',
        '  return generateText({ ...o });',
        '}',
      ],
    ],
    [
      'a named argument that holds only a system text',
      [
        'generateText({ prompt, ...capJson({ input: { system: x }, modelId }) });',
      ],
    ],
    [
      'a limit in the call that a later property replaces',
      ['generateText({ ...truncate({ prompt: q }), prompt: q });'],
    ],
    [
      'a limit on the system message',
      [
        "generateText({ messages: [{ role: 'system', content: capJson(y) }, x] });",
      ],
    ],
    [
      'a count written into the text',
      [
        'generateText({ prompt: `${x} ${countTokens(x)} ${estimateTokens(x)}` });',
      ],
    ],
    [
      'a limit in the call that no input option gets',
      ['generateText({ prompt: q, headers: { size: countTokens(q) } });'],
    ],
    [
      'a limit on each message, not on their number',
      ['generateText({ messages: all.map((m) => truncate(m, 9)) });'],
    ],
    [
      'such a limit held in a const of the callback',
      [
        'generateText({',
        '  messages: all.map((m) => { const t = truncate(m, 9); return t; }),',
        '});',
      ],
    ],
  ])('does not count %s', (_label, lines) => {
    expect(budget(...lines)).toEqual([false, []]);
  });

  it('doubts a cut that may be one of the texts, not of their length', () => {
    expect(
      budget(
        "import { embedMany } from 'ai';",
        'embedMany({ model, values: all.slice(0, 10) });'
      )
    ).toEqual([false, ['slice@3, a part']]);
  });
});

describe('detectSafeguards: a very long way through a catch', () => {
  // Each condition doubles the ways, and each statement is read inside the one
  // before it, so without a bound the reader runs out of stack.
  it('is not clear, and is read in bounded steps', () => {
    const ways = Array.from(
      { length: 2000 },
      (_, i) => `if (e.x${i}) { a${i}(); } else { b${i}(); }`
    );
    const { hasRetry, safeguardEvidence } = safeguards(
      'async function go(doc) {',
      '  for (let i = 0; i < 3; i++) {',
      '    try { return await generateText({ prompt: doc }); }',
      `    catch (e) { ${ways.join('\n')} }`,
      '  }',
      '}'
    );
    expect(hasRetry).toBe(false);
    expect(safeguardEvidence).toMatchObject([
      { safeguard: 'retry', isPart: true },
    ]);
  });
});
