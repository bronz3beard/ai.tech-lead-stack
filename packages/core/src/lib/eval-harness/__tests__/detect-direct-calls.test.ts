import { PARSED_SDKS } from '../../stack/ai-rules';
import { parseSource } from '../ast';
import { detectDirectCalls, sdkImports } from '../detect-direct-calls';

type Files = Record<string, string | string[]>;

/** Runs the detector on `src/a.ts` of a small repository. */
function detect(files: Files) {
  const sources = new Map(
    Object.entries(files).map(([path, text]) => [
      path,
      parseSource({ path, text: [text].flat().join('\n') }),
    ])
  );
  const used = new Set(
    [...sources.values()].flatMap((sf) => [...sdkImports(sf).used])
  );
  return detectDirectCalls({ sf: sources.get('src/a.ts')!, sources, used });
}
const one = (...lines: string[]) => detect({ 'src/a.ts': lines });
const provider = (...lines: string[]) =>
  one(...lines).calls.map((c) => `${c.provider.name}/${c.provider.locality}`);

const SETUP: Record<string, { lines: string[]; client: string }> = {
  openai: {
    lines: ["import OpenAI from 'openai';", 'const c = new OpenAI();'],
    client: 'openai/cloud',
  },
  '@anthropic-ai/sdk': {
    lines: [
      "import Anthropic from '@anthropic-ai/sdk';",
      'const c = new Anthropic();',
    ],
    client: 'anthropic/cloud',
  },
  '@google/genai': {
    lines: [
      "import { GoogleGenAI } from '@google/genai';",
      'const c = new GoogleGenAI({ apiKey });',
      "const chat = c.chats.create({ model: 'm-1' });",
    ],
    client: 'google/cloud',
  },
  ollama: { lines: ["import c from 'ollama';"], client: 'ollama/local' },
};

describe('detectDirectCalls: every call form', () => {
  const forms = PARSED_SDKS.flatMap((sdk) =>
    sdk.forms.flatMap((f) =>
      f.calls.map((call) => ({
        name: `${sdk.package} ${call}`,
        pkg: sdk.package,
        call,
        on: f.session ? 'chat' : 'c',
        embedding: f.embedding ?? false,
      }))
    )
  );

  it('pins the list', () => {
    expect(forms.map((f) => f.name)).toMatchInlineSnapshot(`
      [
        "openai responses.create",
        "openai responses.parse",
        "openai responses.stream",
        "openai chat.completions.create",
        "openai chat.completions.parse",
        "openai chat.completions.stream",
        "openai chat.completions.runTools",
        "openai embeddings.create",
        "@anthropic-ai/sdk messages.create",
        "@anthropic-ai/sdk messages.parse",
        "@anthropic-ai/sdk messages.stream",
        "@anthropic-ai/sdk beta.messages.create",
        "@anthropic-ai/sdk beta.messages.parse",
        "@anthropic-ai/sdk beta.messages.stream",
        "@anthropic-ai/sdk beta.messages.toolRunner",
        "@google/genai models.generateContent",
        "@google/genai models.generateContentStream",
        "@google/genai models.embedContent",
        "@google/genai interactions.create",
        "@google/genai sendMessage",
        "@google/genai sendMessageStream",
        "ollama chat",
        "ollama generate",
        "ollama embed",
        "ollama embeddings",
      ]
    `);
  });

  it.each(forms)('finds $name', ({ pkg, call, on, embedding }) => {
    const { lines, client } = SETUP[pkg];
    const { calls, untraced } = one(
      ...lines,
      `await ${on}.${call}({ model: 'm-1' });`
    );
    expect(untraced).toEqual([]);
    expect(
      calls.map((c) => [
        c.callee,
        c.line,
        `${c.provider.name}/${c.provider.locality}`,
        c.modelId,
      ])
    ).toEqual([[call, lines.length + 1, client, 'm-1']]);
    // `….parse` without a format asks for no shape.
    const byName = /runTools|toolRunner/.test(call)
      ? 'tool-use'
      : 'text-generation';
    expect(calls[0].class).toBe(embedding ? 'embedding' : byName);
  });
});

describe('detectDirectCalls: options', () => {
  const facts = (pkg: string, call: string) =>
    one(...SETUP[pkg].lines, call).calls.map((c) =>
      [
        c.class,
        c.usesTools && 'tools',
        c.usesSchema && 'schema',
        c.hasOutputCap && 'cap',
      ]
        .filter(Boolean)
        .join(' ')
    );

  it.each([
    [
      'openai',
      'c.responses.create({ text: { format: zodTextFormat(S, "s") }, max_output_tokens: 9 });',
      'structured-output schema cap',
    ],
    [
      'openai',
      "c.responses.create({ text: { format: { type: 'text' } } });",
      'text-generation',
    ],
    [
      'openai',
      "c.responses.create({ text: { verbosity: 'low' }, tools });",
      'tool-use tools',
    ],
    [
      'openai',
      "c.chat.completions.create({ response_format: { type: 'json_schema', json_schema }, max_completion_tokens: 9 });",
      'structured-output schema cap',
    ],
    [
      'openai',
      "c.chat.completions.create({ response_format: { type: 'json_object' }, max_tokens: 9 });",
      'structured-output cap',
    ],
    [
      'openai',
      "const f = { type: 'text' } as const; c.chat.completions.create({ response_format: f });",
      'text-generation',
    ],
    [
      'openai',
      'c.chat.completions.create({ response_format: undefined, tools: undefined });',
      'text-generation',
    ],
    [
      'openai',
      'const body = { tools, max_tokens: 5 }; c.chat.completions.create(body);',
      'tool-use tools cap',
    ],
    [
      '@anthropic-ai/sdk',
      'c.messages.create({ max_tokens: 9, output_config: { format: zodOutputFormat(S) } });',
      'structured-output schema cap',
    ],
    [
      '@anthropic-ai/sdk',
      "c.messages.create({ max_tokens: 9, output_config: { effort: 'low' } });",
      'text-generation cap',
    ],
    [
      '@google/genai',
      'c.models.generateContent({ config: { responseSchema: S, maxOutputTokens: 9 } });',
      'structured-output schema cap',
    ],
    [
      '@google/genai',
      'const all = { a: S }; c.models.generateContent({ config: { responseSchema: all.a } });',
      'structured-output schema',
    ],
    [
      '@google/genai',
      'const f = (o: any) => c.models.generateContent({ config: { responseSchema: o.schema } });',
      'structured-output',
    ],
    [
      '@google/genai',
      'c.models.generateContent({ config: { responseJsonSchema: S, tools } });',
      'tool-use tools schema',
    ],
    [
      '@google/genai',
      "c.interactions.create({ response_format: { type: 'text', schema }, generation_config: { max_output_tokens: 9 } });",
      'structured-output schema cap',
    ],
    [
      '@google/genai',
      "c.interactions.create({ response_format: [{ type: 'text' }, { type: 'image' }], tools });",
      'tool-use tools',
    ],
    [
      'ollama',
      "c.chat({ format: 'json', options: { num_predict: 9 } });",
      'structured-output cap',
    ],
    [
      'ollama',
      "c.generate({ format: { type: 'object' } });",
      'structured-output schema',
    ],
    ['ollama', "c.chat({ format: '' });", 'text-generation'],
    [
      'openai',
      "c.chat.completions.create({ response_format: { type: 'text' as const } });",
      'text-generation',
    ],
    [
      'openai',
      "const T = 'json_object'; c.chat.completions.create({ response_format: { type: T } });",
      'structured-output',
    ],
    [
      'openai',
      'const f = (format?: any) => c.chat.completions.create({ response_format: format });',
      'structured-output',
    ],
    [
      'openai',
      "let f = { type: 'text' }; c.chat.completions.create({ response_format: f as any });",
      'structured-output',
    ],
    [
      'openai',
      "const base = { max_tokens: 5, response_format: { type: 'json_schema', json_schema } }; c.chat.completions.create({ ...base, messages });",
      'structured-output schema cap',
    ],
    [
      'openai',
      "const base = { response_format: { type: 'json_schema', json_schema } }; c.chat.completions.create({ ...base, response_format: { type: 'text' } });",
      'text-generation',
    ],
  ])('%s %s → %s', (pkg, call, expected) => {
    expect(facts(pkg, call)).toEqual([expected]);
  });

  it('reads a chat’s options, unless the message has its own config', () => {
    const chat = (message: string) =>
      one(
        "import { GoogleGenAI } from '@google/genai';",
        'const ai = new GoogleGenAI({ apiKey });',
        "const chat = ai.chats.create({ model: 'g', config: { tools } });",
        `chat.sendMessage(${message});`
      ).calls.map((c) => [c.class, c.modelId]);
    expect(chat('{ message }')).toEqual([['tool-use', 'g']]);
    expect(chat('{ message, config: {} }')).toEqual([['text-generation', 'g']]);
  });
});

describe('detectDirectCalls: a model id that looks like a secret', () => {
  it('is not copied', () => {
    const { lines } = SETUP.openai;
    const key = `sk-${'a1'.repeat(15)}`;
    const call = `c.responses.create({ model: '${key}' });`;
    expect(one(...lines, call).calls.map((c) => c.modelId)).toEqual([null]);
  });
});

describe('detectDirectCalls: the client’s address', () => {
  const openai = (options: string, ...before: string[]) =>
    provider(
      "import OpenAI, { AzureOpenAI } from 'openai';",
      ...before,
      `const c = new OpenAI(${options});`,
      'c.responses.create({});'
    );

  it.each([
    ['', 'openai/cloud'],
    ['{ apiKey }', 'openai/cloud'],
    ["{ baseURL: 'http://localhost:11434/v1' }", 'openai-compatible/local'],
    [
      '{ baseURL: process.env.LOCAL_MODEL_ENDPOINT }',
      'openai-compatible/local',
    ],
    ['{ baseURL: process.env.PROXY }', 'openai-compatible/unknown'],
    ['{ baseURL }', 'openai-compatible/unknown'],
    ['{ ...options }', 'openai-compatible/unknown'],
    ['options', 'openai-compatible/unknown'],
    ["{ ['baseURL']: process.env.X }", 'openai-compatible/unknown'],
    ["{ baseURL: 'https://api.openai.com/v1' }", 'openai/cloud'],
    [
      "{ baseURL: 'https://localhost.example.com' }",
      'openai-compatible/unknown',
    ],
    [
      "{ baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/' }",
      'google/cloud',
    ],
  ])('new OpenAI(%s) → %s', (options, expected) => {
    expect(openai(options)).toEqual([expected]);
  });

  it('does not trust options that are changed later', () => {
    const o = "const o: any = {}; if (local) o.baseURL = 'http://localhost:1';";
    expect(openai('o', o)).toEqual(['openai-compatible/unknown']);
  });

  it('follows a const that holds the address', () => {
    const url = "const baseURL = 'http://127.0.0.1:1234/v1';";
    expect(openai('{ baseURL }', url)).toEqual(['openai-compatible/local']);
  });

  it.each([
    [
      "new AzureOpenAI({ endpoint: 'https://x.openai.azure.com' })",
      'openai/cloud',
    ],
    ['new AzureOpenAI({ endpoint })', 'openai-compatible/unknown'],
  ])('%s → %s', (client, expected) => {
    expect(
      provider(
        "import { AzureOpenAI } from 'openai';",
        `${client}.responses.create({});`
      )
    ).toEqual([expected]);
  });

  it.each([
    ['{ host: process.env.OLLAMA_HOST }', 'ollama/unknown'],
    ["{ host: 'http://localhost:11434' }", 'ollama/local'],
    ['', 'ollama/local'],
  ])('new Ollama(%s) → %s', (options, expected) => {
    expect(
      provider(
        "import { Ollama } from 'ollama';",
        `new Ollama(${options}).chat({});`
      )
    ).toEqual([expected]);
  });

  it('never prints a client’s options', () => {
    const text = JSON.stringify(
      one(
        "import OpenAI from 'openai';",
        "new OpenAI({ apiKey: 'sk-secret' }).responses.create({});"
      ).calls.map((c) => c.provider)
    );
    expect(text).not.toContain('sk-secret');
  });
});

describe('detectDirectCalls: tracing the client', () => {
  const lib = "import OpenAI from 'openai';";
  const call = 'client.responses.create({});';

  it.each([
    ['a named export', `${lib} export const client = new OpenAI();`],
    [
      'an export list',
      `${lib} const c = new OpenAI(); export { c as client };`,
    ],
  ])('follows one relative import: %s', (_label, text) => {
    const { calls, untraced } = detect({
      'src/lib/openai.ts': text,
      'src/a.ts': ["import { client } from './lib/openai.js';", call],
    });
    expect(untraced).toEqual([]);
    expect(calls.map((c) => [c.provider.name, c.clientFile])).toEqual([
      ['openai', 'src/lib/openai.ts'],
    ]);
  });

  it.each([
    'export default new OpenAI();',
    'const c = new OpenAI(); export default c;',
  ])('follows a default export: %s', (text) => {
    const { calls } = detect({
      'src/openai.ts': `${lib} ${text}`,
      'src/a.ts': ["import client from './openai';", call],
    });
    expect(calls).toHaveLength(1);
  });

  it.each([
    'class A { private c = new OpenAI(); f() { return this.c.responses.create({}); } }',
    'class A { c; constructor() { this.c = new OpenAI(); } f() { return this.c.responses.create({}); } }',
  ])('reads a class field: %s', (text) => {
    expect(one(lib, text).calls).toHaveLength(1);
  });

  it.each([
    ['a parameter', { 'src/a.ts': `${lib} const f = (client) => ${call}` }],
    [
      'a parameter with a type of the project',
      {
        'src/a.ts': `${lib} interface Client { responses: any } const f = (client: Client) => ${call}`,
      },
    ],
    [
      'a parameter whose default is a function’s result',
      { 'src/a.ts': `${lib} const f = (client = make()) => ${call}` },
    ],
    [
      'a variable that also gets another value',
      {
        'src/a.ts': `${lib} let client; client = new OpenAI(); client = make(); ${call}`,
      },
    ],
    [
      'a variable that is also set by a pattern',
      {
        'src/a.ts': `${lib} let client; client = new OpenAI(); ({ client } = make()); ${call}`,
      },
    ],
    [
      'a parameter that may be of two packages',
      {
        'src/a.ts': `${lib} import Anthropic from '@anthropic-ai/sdk'; const f = (client: OpenAI | Anthropic) => ${call}`,
      },
    ],
    [
      'a variable that gets clients of two packages',
      {
        'src/a.ts': `${lib} import Anthropic from '@anthropic-ai/sdk'; let client; client = new OpenAI(); client = new Anthropic(); ${call}`,
      },
    ],
    [
      'a second hop',
      {
        'src/b.ts': `${lib} export const client = new OpenAI();`,
        'src/index.ts': "export { client } from './b';",
        'src/a.ts': `import { client } from './index'; ${call}`,
      },
    ],
    [
      'a path alias',
      {
        'src/b.ts': `${lib} export const client = new OpenAI();`,
        'src/a.ts': `import { client } from '@/b'; ${call}`,
      },
    ],
    [
      'a function’s result',
      { 'src/a.ts': `${lib} const client = make(); ${call}` },
    ],
    [
      'a field set twice',
      {
        'src/a.ts': `${lib} class A { client = new OpenAI(); set(x) { this.client = x; } f() { this.${call} } }`,
      },
    ],
    [
      'one of two packages',
      {
        'src/a.ts': `${lib} import Anthropic from '@anthropic-ai/sdk'; const client = isTest ? new Anthropic() : new OpenAI(); ${call}`,
      },
    ],
    [
      'one of two objects that are not known',
      { 'src/a.ts': `${lib} const client = isTest ? fake : make(); ${call}` },
    ],
    [
      'a resource taken off the client',
      {
        'src/a.ts': `${lib} const { responses } = new OpenAI(); responses.create({});`,
      },
    ],
  ])('names the file when the client is %s', (_label, files) => {
    expect(detect(files as Files)).toEqual({
      calls: [],
      untraced: ['responses.create'],
      others: [],
    });
  });

  it.each([
    ['a type', '(client: OpenAI) => client.responses.create({})'],
    [
      'a type or nothing',
      '(client?: OpenAI | null) => client!.responses.create({})',
    ],
    [
      'two types of one package',
      '(client: OpenAI | AzureOpenAI) => client.responses.create({})',
    ],
    [
      'a type and a new one',
      '(client: OpenAI = new OpenAI()) => client.responses.create({})',
    ],
    ['a new one', '(client = new OpenAI()) => client.responses.create({})'],
    [
      'a part with a type',
      '({ client }: { client: OpenAI }) => client.responses.create({})',
    ],
    [
      'a part of a named type',
      '({ client: c }: Deps) => c.responses.create({})',
    ],
    [
      'a member with a type',
      '(deps: Deps) => deps.client.responses.create({})',
    ],
    [
      'an own one, else a new one',
      '(own?: OpenAI) => { const c = own ?? new OpenAI(); return c.responses.create({}); }',
    ],
    [
      'a field of the constructor',
      'class { constructor(private client: OpenAI) {} f() { return this.client.responses.create({}); } }',
    ],
    [
      'a field of the constructor and a new one',
      'class { constructor(private client = new OpenAI()) {} f() { return this.client.responses.create({}); } }',
    ],
    [
      'a field with a type',
      'class { client: OpenAI; constructor(o) { this.client = o.client; } f() { return this.client.responses.create({}); } }',
    ],
    [
      'a field that gets a parameter',
      'class { client; constructor(own: OpenAI) { this.client = own; } f() { return this.client.responses.create({}); } }',
    ],
    [
      'one of two new ones',
      '() => { let c; c = local ? new OpenAI({ baseURL }) : new OpenAI(); return c.responses.create({}); }',
    ],
    [
      'a new one, or another object',
      '() => { const c = isTest ? fake : new OpenAI(); return c.responses.create({}); }',
    ],
    [
      'what comes in, else a new one',
      '(own) => { const c = own ?? new OpenAI(); return c.responses.create({}); }',
    ],
  ])(
    'knows the package but no address of a client from outside: %s',
    (_, f) => {
      const deps =
        "import { AzureOpenAI } from 'openai'; interface Deps { client: OpenAI }";
      const { calls, untraced } = one(lib, deps, `export const x = ${f};`);
      expect(untraced).toEqual([]);
      expect(
        calls.map((c) => [c.callee, c.provider.locality, c.isUnreadAddress])
      ).toEqual([['responses.create', 'unknown', true]]);
    }
  );

  it('knows the package of a type that is only imported as a type', () => {
    const { calls } = detect({
      'src/a.ts': `import type { Ollama as Llm } from 'ollama'; export const f = (llm: Llm) => llm.chat({});`,
    });
    expect(calls.map((c) => c.provider.locality)).toEqual(['unknown']);
  });

  it.each([
    [
      'let client: OpenAI | undefined; const f = () => { client ??= new OpenAI(); return client.responses.create({}); };',
      'openai/cloud',
    ],
    [
      "let client = null; const f = () => { if (!client) client = new OpenAI({ baseURL: 'http://localhost:11434/v1' }); return client.responses.create({}); };",
      'openai-compatible/local',
    ],
  ])('reads the address of the one client a variable gets: %s', (text, is) => {
    expect(provider(lib, text)).toEqual([is]);
  });

  it('names a one-word call only near its package', () => {
    const files = {
      'src/b.ts':
        "import { Ollama } from 'ollama'; export const make = () => new Ollama(); export let llm = make();",
      'src/a.ts': "import { llm } from './b'; llm.chat({}); room.chat({});",
    };
    expect(detect(files).untraced).toEqual(['chat']);
    expect(detect({ ...files, 'src/a.ts': 'room.chat({});' }).untraced).toEqual(
      []
    );
  });

  it('leaves another package’s client alone', () => {
    const { calls, untraced } = detect({
      'src/b.ts': "import Anthropic from '@anthropic-ai/sdk';",
      'src/a.ts':
        "import { Client } from 'pg'; const db = new Client(); db.messages.create({});",
    });
    expect([calls, untraced]).toEqual([[], []]);
  });

  it('does not take a shadowing name for the client', () => {
    expect(
      one(
        "import ollama from 'ollama';",
        'const f = (ollama) => ollama.chat();'
      )
    ).toEqual({ calls: [], untraced: ['chat'], others: [] });
  });

  it.each([
    'const completions = c.chat.completions; completions.create({});',
    'const { client } = { client: c }; const chat = c.chat; chat.completions.create({});',
  ])('follows a resource held in a const: %s', (text) => {
    const { calls } = one(lib, 'const c = new OpenAI();', text);
    expect(calls.map((x) => x.callee)).toEqual(['chat.completions.create']);
  });

  it('follows it on a client from another file', () => {
    const { calls } = detect({
      'src/lib.ts': `${lib} export const openai = new OpenAI();`,
      'src/a.ts':
        "import { openai } from './lib'; const completions = openai.chat.completions; completions.create({});",
    });
    expect(calls).toHaveLength(1);
  });

  it('names a call on a resource taken off a client', () => {
    const { untraced } = one(
      lib,
      'const { completions } = make().chat; completions.create({});'
    );
    expect(untraced).toEqual(['chat.completions.create']);
  });

  it.each([
    [
      'a barrel file',
      {
        'src/lib/client.ts':
          "import { Ollama } from 'ollama'; export const ollama = new Ollama();",
        'src/lib/index.ts': "export * from './client';",
        'src/a.ts': "import { ollama } from './lib'; ollama.chat({});",
      },
    ],
    [
      'an import exported again',
      {
        'src/client.ts':
          "import { Ollama } from 'ollama'; export const ollama = new Ollama();",
        'src/lib.ts': "import { ollama } from './client'; export { ollama };",
        'src/a.ts': "import { ollama } from './lib'; ollama.chat({});",
      },
    ],
    [
      'a factory',
      {
        'src/lib.ts':
          "import { Ollama } from 'ollama'; export const get = () => new Ollama();",
        'src/a.ts': "import { get } from './lib'; const o = get(); o.chat({});",
      },
    ],
  ])('names a one-word call on a client from %s', (_label, files) => {
    expect(detect(files as unknown as Files).untraced).toEqual(['chat']);
  });

  it('names the calls of a known client that no rule reads', () => {
    const { calls, untraced, others } = one(
      lib,
      'const c = new OpenAI();',
      'c.responses.create({}); c.images.generate({}); c.completions.create({}); c.models.list();'
    );
    expect(calls).toHaveLength(1);
    expect(untraced).toEqual([]);
    expect(others).toEqual(['completions.create', 'images.generate']);
  });

  it('stays fast on 1 MB of calls', () => {
    const started = process.cpuUsage();
    const files = { 'src/x.ts': `${lib} export const c = new OpenAI();` };
    const times = (text: string) => text.repeat(1_000_000 / text.length);
    const { calls } = detect({
      ...files,
      'src/a.ts': `import { c } from './x'; ${times('c.responses.create({});')}`,
    });
    expect(calls.length).toBeGreaterThan(40_000);
    detect({
      'src/x.ts': `${lib} ${times('a();')}`,
      'src/a.ts': `import { o } from './x'; ${times('o.chat();')}`,
    });
    detect({
      'src/a.ts': `${lib} class A { c = new OpenAI(); f() { ${times('this.x=1;')} this.c.responses.create({}); } }`,
    });
    const { user, system } = process.cpuUsage(started);
    // Not the time on the clock: other programs may keep the machine busy. It
    // takes 5 s on a fast computer.
    expect((user + system) / 1000).toBeLessThan(30_000);
  }, 90_000);
});
