import { parseSource } from '../ast';
import { classifyProvider, factoriesIn } from '../classify-provider';
import { detectSdkCalls } from '../detect-sdk-calls';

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
