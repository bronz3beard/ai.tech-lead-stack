import { parseSource } from '../ast';
import { classifyProvider, factoriesIn, modelIdOf } from '../classify-provider';
import { detectSdkCalls } from '../detect-sdk-calls';
import { graphOf } from './fixtures/graph-of';

const candidates = [{ name: 'anthropic' as const, locality: 'cloud' as const }];

/** Provider name and locality of the file's first SDK call. */
const classify = (...lines: string[]) => {
  const sf = parseSource({
    path: 'src/a.ts',
    text: ["import { generateText } from 'ai';", ...lines].join('\n'),
  });
  const [{ call }] = detectSdkCalls(sf);
  const p = classifyProvider({ sf, call, candidates });
  return [p.name, p.locality, p.candidates ?? null];
};

describe('classifyProvider', () => {
  it.each([
    [
      'anthropic(…) from @ai-sdk/anthropic',
      ["import { anthropic } from '@ai-sdk/anthropic';"],
      "anthropic('claude-opus-5-5')",
      ['anthropic', 'cloud', null],
    ],
    [
      'a createAnthropic binding',
      [
        "import { createAnthropic } from '@ai-sdk/anthropic';",
        'const a = createAnthropic({ apiKey });',
      ],
      "a('claude-opus-5-5')",
      ['anthropic', 'cloud', null],
    ],
    [
      'google.chat(…) from @ai-sdk/google',
      ["import { google } from '@ai-sdk/google';"],
      "google.chat('gemini-3')",
      ['google', 'cloud', null],
    ],
    [
      'createOpenAI without baseURL',
      ["import { createOpenAI } from '@ai-sdk/openai';"],
      "createOpenAI({ apiKey })('gpt-5')",
      ['openai', 'cloud', null],
    ],
    [
      'createOpenAI with baseURL process.env.LOCAL_MODEL_ENDPOINT',
      ["import { createOpenAI } from '@ai-sdk/openai';"],
      "createOpenAI({ baseURL: process.env.LOCAL_MODEL_ENDPOINT })('gemma4:31b')",
      ['openai-compatible', 'local', null],
    ],
    [
      'createOpenAI with a localhost baseURL',
      [
        "import { createOpenAI } from '@ai-sdk/openai';",
        "const o = createOpenAI({ baseURL: 'http://127.0.0.1:11434/v1' });",
      ],
      "o('llama3.1:8b')",
      ['openai-compatible', 'local', null],
    ],
    [
      'createOpenAI with another baseURL',
      ["import { createOpenAI } from '@ai-sdk/openai';"],
      'createOpenAI({ baseURL: process.env.PROXY_URL })(id)',
      ['openai-compatible', 'unknown', null],
    ],
    [
      'an imported model',
      ["import { model } from './models';"],
      'model',
      ['unknown', 'dynamic', candidates],
    ],
    [
      'a call to a non-factory',
      ["import { resolveModel } from './models';"],
      'resolveModel(id)',
      ['unknown', 'dynamic', candidates],
    ],
  ])('%s', (_label, header, model, expected) => {
    expect(classify(...header, `generateText({ model: ${model} });`)).toEqual(
      expected
    );
  });
});

describe('classifyProvider, a client behind a condition', () => {
  const imports = [
    "import { createAnthropic } from '@ai-sdk/anthropic';",
    "import { createOpenAI } from '@ai-sdk/openai';",
  ];
  const cloud = ['anthropic', 'cloud', null];
  const dynamic = ['unknown', 'dynamic', candidates];
  it.each([
    ['key ? createAnthropic({ apiKey: key }) : null', cloud],
    ['key ? createAnthropic({ apiKey: key }) : undefined', cloud],
    ['(!key ? null : (createAnthropic()))', cloud],
    ['a ? createAnthropic() : b ? createAnthropic() : null', dynamic],
    ['a ? null : b ? createAnthropic() : null', cloud],
    ['big ? createAnthropic() : createOpenAI()', dynamic],
    ['key ? createAnthropic() : made()', dynamic],
    ['key ? null : null', dynamic],
  ])('const c = %s', (client, expected) => {
    expect(
      classify(
        ...imports,
        `const c = ${client};`,
        'generateText({ model: c(id) });'
      )
    ).toEqual(expected);
  });
});

describe('factoriesIn', () => {
  it('lists every factory call in a file, sorted and unique', () => {
    const sf = parseSource({
      path: 'src/registry.ts',
      text: [
        "import { anthropic, createAnthropic } from '@ai-sdk/anthropic';",
        "import { google } from '@ai-sdk/google';",
        "import { createOpenAI } from '@ai-sdk/openai';",
        'const local = createOpenAI({ baseURL: process.env.OLLAMA_URL });',
        "const a = createAnthropic({}); anthropic('x');",
        "google.chat('g'); createOpenAI({})('y'); other('z');",
      ].join('\n'),
    });
    expect(factoriesIn(sf)).toEqual([
      { name: 'anthropic', locality: 'cloud' },
      { name: 'google', locality: 'cloud' },
      { name: 'openai', locality: 'cloud' },
      { name: 'openai-compatible', locality: 'local' },
    ]);
  });
});

describe('text with a secret', () => {
  const SECRET = 'zzTOPSECRETzz-0007';
  const first = (model: string) => {
    const sf = parseSource({
      path: 'src/a.ts',
      text: `import { generateText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
generateText({ model: ${model} });`,
    });
    const [{ call }] = detectSdkCalls(sf);
    return {
      evidence: classifyProvider({ sf, call, candidates }).evidence,
      modelId: modelIdOf({ sf, call }),
    };
  };
  it.each([
    [
      'a known factory',
      `createOpenAI({ apiKey: '${SECRET}' })('gpt-4')`,
      "createOpenAI({ apiKey: '…' })('gpt-4')",
    ],
    [
      'another function',
      `makeModel({ apiKey: '${SECRET}' })`,
      "model built elsewhere: makeModel({ apiKey: '…' })",
    ],
    [
      'a key that the cut would end in the middle',
      `createOpenAI({ baseURL: '${'x'.repeat(75)}', apiKey: '${SECRET}' })('a')`,
      `createOpenAI({ baseURL: '${'x'.repeat(75)}', apiKey: '…' })('a`,
    ],
  ])('is not copied from %s', (_label, model, expected) => {
    expect(first(model).evidence).toBe(expected);
  });

  it('is known by its name, and a variable is not one', () => {
    expect(first(`make({ clientSecret: '${SECRET}' })`).evidence).toBe(
      "model built elsewhere: make({ clientSecret: '…' })"
    );
    expect(first('make({ token: process.env.API_TOKEN })').evidence).toBe(
      'model built elsewhere: make({ token: process.env.API_TOKEN })'
    );
  });

  it('is no model id', () => {
    const key = `sk-${'a1'.repeat(15)}`;
    expect(first(`'${key}'`)).toEqual({
      evidence: "model built elsewhere: '…'",
      modelId: null,
    });
    expect(first(`createOpenAI({})('${key}')`).modelId).toBeNull();
    expect(first(`createOpenAI({})('${'a1'.repeat(15)}')`).modelId).toBeNull();
  });

  it('leaves other text as it was', () => {
    expect(first(`createOpenAI({ apiKey })('gpt-4')`)).toEqual({
      evidence: "createOpenAI({ apiKey })('gpt-4')",
      modelId: 'gpt-4',
    });
  });
});

describe('modelIdOf', () => {
  it.each([
    ['a factory call', "anthropic('claude-opus-5-5')", 'claude-opus-5-5'],
    ['a member factory call', "google.chat('gemini-3')", 'gemini-3'],
    ['a createX call', "createOpenAI({})('gpt-5')", 'gpt-5'],
    ['a string', "'gemma4:31b'", 'gemma4:31b'],
    ['a template without substitutions', '`gpt-5`', 'gpt-5'],
    ['an identifier', 'model', null],
    ['a factory call with a variable', 'anthropic(id)', null],
    ['a non-factory call with a string', "resolveModel('gpt-5')", null],
  ])('reads the literal model id from %s', (_label, model, expected) => {
    const sf = parseSource({
      path: 'src/a.ts',
      text: [
        "import { generateText } from 'ai';",
        "import { anthropic } from '@ai-sdk/anthropic';",
        "import { google } from '@ai-sdk/google';",
        "import { createOpenAI } from '@ai-sdk/openai';",
        `generateText({ model: ${model} });`,
      ].join('\n'),
    });
    const [{ call }] = detectSdkCalls(sf);
    expect(modelIdOf({ sf, call })).toBe(expected);
  });

  it.each([
    [
      'a const with a call',
      "const model = openai('a'); generateText({ model });",
      'a',
    ],
    [
      'a const with a string',
      "const ID = 'a'; generateText({ model: ID });",
      'a',
    ],
    [
      'a const as the id',
      "const ID = 'a' as const; generateText({ model: openai(ID) });",
      'a',
    ],
    [
      'a const with a call that takes a const',
      "const ID = 'a'; const m = openai.chat(ID); generateText({ model: m });",
      'a',
    ],
    [
      'a const with a call of a const factory',
      "const own = createOpenAI({}); const m = own('a'); generateText({ model: m });",
      'a',
    ],
    [
      'the nearest const of the name',
      "const model = openai('b'); { const model = openai('a'); generateText({ model }); }",
      'a',
    ],
    ['a let', "let model = openai('a'); generateText({ model });", null],
    ['a var', "var ID = 'a'; generateText({ model: openai(ID) });", null],
    [
      'an import',
      "import { model } from './m'; generateText({ model });",
      null,
    ],
    [
      'a parameter of the name of a const',
      "const model = openai('a'); const go = (model) => generateText({ model });",
      null,
    ],
    [
      'a condition',
      "const model = fast ? openai('a') : openai('b'); generateText({ model });",
      null,
    ],
    [
      'a condition of ids',
      "const ID = fast ? 'a' : 'b'; generateText({ model: openai(ID) });",
      null,
    ],
    [
      'a setting with a default',
      "const ID = process.env.ID ?? 'a'; generateText({ model: openai(ID) });",
      null,
    ],
    [
      'another function',
      "const model = pick('a'); generateText({ model });",
      null,
    ],
    [
      'a wrapped model',
      "const model = wrap({ model: openai('a') }); generateText({ model });",
      null,
    ],
    [
      'a part of an object',
      "const { ID } = { ID: 'a' }; generateText({ model: openai(ID) });",
      null,
    ],
    [
      'a const of another const',
      "const A = 'a'; const ID = A; generateText({ model: openai(ID) });",
      'a',
    ],
  ])('reads the model id from %s', (_label, code, expected) => {
    const sf = parseSource({
      path: 'src/a.ts',
      text: [
        "import { generateText } from 'ai';",
        "import { createOpenAI, openai } from '@ai-sdk/openai';",
        code,
      ].join('\n'),
    });
    const [{ call }] = detectSdkCalls(sf);
    expect(modelIdOf({ sf, call })).toBe(expected);
  });
});

describe('classifyProvider, cases a reviewer found (E1c.4)', () => {
  const dyn = ['unknown', 'dynamic', candidates];
  const unknown = ['openai-compatible', 'unknown', null];
  const openai = "import { createOpenAI } from '@ai-sdk/openai';";
  const anthropic = "import { createAnthropic } from '@ai-sdk/anthropic';";
  const imp = "import { anthropic } from '@ai-sdk/anthropic';";
  it.each([
    ['a shorthand baseURL', [openai, 'createOpenAI({ baseURL })(id)'], unknown],
    ['a spread', [openai, 'createOpenAI({ ...opts })(id)'], unknown],
    ['options in a variable', [openai, 'createOpenAI(opts)(id)'], unknown],
    [
      'a let binding',
      [anthropic, 'let a = createAnthropic({});', 'a(id)'],
      dyn,
    ],
    [
      'a parameter shadowing a const',
      [anthropic, 'const a = createAnthropic({});', 'function f(a) {', 'a(id)'],
      dyn,
    ],
    [
      'a const in another function',
      [anthropic, 'function g() { const a = createAnthropic({}); }', 'a(id)'],
      dyn,
    ],
    [
      'a local const shadowing an import',
      [
        "import { anthropic } from '@ai-sdk/anthropic';",
        'function f() {',
        'const anthropic = pick();',
        'anthropic(id)',
      ],
      dyn,
    ],
    [
      'a destructured parameter shadowing an import',
      [imp, 'function f({ anthropic }) {', 'anthropic(id)'],
      dyn,
    ],
    [
      'a destructured const shadowing an import',
      [imp, 'function f() {', 'const [anthropic] = pick();', 'anthropic(id)'],
      dyn,
    ],
    [
      'a catch variable',
      [imp, 'try {} catch (anthropic) {', 'anthropic(id)'],
      dyn,
    ],
    [
      'a loop variable',
      [imp, 'for (const anthropic of all) {', 'anthropic(id)'],
      dyn,
    ],
    [
      'a named function expression shadowing an import',
      [imp, 'const f = function anthropic() {', 'anthropic(id)'],
      dyn,
    ],
  ])('%s', (_label, lines, expected) => {
    const head = lines.slice(0, -1);
    const close = head.some((l) => l.endsWith('{')) ? '}' : '';
    const call = `generateText({ model: ${lines.at(-1)} });`;
    expect(classify(...head, call, close)).toEqual(expected);
  });
});

describe('the model of a package', () => {
  const place = async (model: string) => {
    const { touchpoints, notes } = await graphOf({
      'package.json':
        '{"dependencies":{"ai":"7","@ai-sdk/groq":"4","ollama-ai-provider":"1"}}',
      'src/a.ts': [
        "import { generateText } from 'ai';",
        "import { createGroq, groq } from '@ai-sdk/groq';",
        "import { createOllama, ollama } from 'ollama-ai-provider';",
        "import { pick } from './models';",
        `export const go = (q, id) => generateText({ model: ${model}, prompt: q });`,
      ].join('\n'),
      'src/models.ts': 'export const pick = (key) => all[key];',
    });
    const [{ provider, modelId }] = touchpoints;
    return {
      provider: `${provider.name} ${provider.locality}`,
      evidence: provider.evidence,
      modelId,
      open: notes
        .filter((n) => n.rung === 'LR7-context-budget')
        .flatMap((n) => n.evidence),
    };
  };

  it.each([
    ["ollama('gemma4:12b')", 'ollama local', 'gemma4:12b'],
    [
      "ollama.embedding('nomic-embed-text')",
      'ollama local',
      'nomic-embed-text',
    ],
    ['ollama(id)', 'ollama local', null],
    [
      "createOllama({ baseURL: 'http://localhost:1/api' })('a')",
      'ollama local',
      'a',
    ],
    [
      "createOllama({ baseURL: process.env.OLLAMA_URL })('a')",
      'ollama local',
      'a',
    ],
    ["groq('llama-3.1-8b-instant')", 'unknown unknown', 'llama-3.1-8b-instant'],
    ["createGroq()('a')", 'unknown unknown', 'a'],
    [
      "createGroq({ baseURL: 'http://127.0.0.1:1' })('a')",
      'unknown local',
      'a',
    ],
  ])('%s', async (model, provider, modelId) => {
    expect(await place(model)).toEqual({
      provider,
      evidence: model,
      modelId,
      open: [],
    });
  });

  it.each([
    "createOllama({ baseURL: process.env.LLM })('a')",
    "createOllama({ ...options })('a')",
  ])(
    'names the call when the address may be that of this machine: %s',
    async (model) => {
      expect(await place(model)).toEqual({
        provider: 'ollama unknown',
        evidence: model,
        modelId: 'a',
        open: ['src/a.ts:5'],
      });
    }
  );

  it('names the file to open for a key that looks like a small model', async () => {
    expect(await place("pick('gpt-4o-mini')")).toEqual({
      provider: 'unknown dynamic',
      evidence: "model built elsewhere: pick('gpt-4o-mini')",
      modelId: null,
      open: ['src/models.ts'],
    });
  });

  it('names the call when no file is found for the function', async () => {
    const { modelId, open } = await place("gone('gpt-4o-mini')");
    expect([modelId, open]).toEqual([null, ['src/a.ts:5']]);
  });

  it('says nothing of a key that names no small model', async () => {
    const { modelId, open } = await place("pick('fast')");
    expect([modelId, open]).toEqual([null, []]);
  });
});
