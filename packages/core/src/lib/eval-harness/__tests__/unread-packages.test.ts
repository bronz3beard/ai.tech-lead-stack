import { UNREAD_PACKAGES } from '../../stack/ai-rules';
import { parseSource } from '../ast';
import { unreadPackages } from '../unread-packages';
import { type Files, graphOf } from './fixtures/graph-of';

const named = (text: string, path = 'a.ts') =>
  unreadPackages(parseSource({ path, text }));

/** One import per entry of the list, and the package it names. */
const IMPORTS: [string, string][] = [
  ['langchain', 'langchain'],
  ['langchain/chat_models/universal', 'langchain'],
  ['@langchain/openai', '@langchain/openai'],
  ['@langchain/core/prompts', '@langchain/core'],
  ['@mastra/core/agent', '@mastra/core'],
  ['llamaindex', 'llamaindex'],
  ['@llamaindex/openai', '@llamaindex/openai'],
  ['@openai/agents', '@openai/agents'],
  ['@openai/agents-core', '@openai/agents-core'],
  ['@openai/agents-openai', '@openai/agents-openai'],
  ['@openai/agents-realtime', '@openai/agents-realtime'],
  ['@openai/codex-sdk', '@openai/codex-sdk'],
  ['@anthropic-ai/claude-agent-sdk', '@anthropic-ai/claude-agent-sdk'],
  ['@anthropic-ai/claude-code', '@anthropic-ai/claude-code'],
  ['@anthropic-ai/bedrock-sdk', '@anthropic-ai/bedrock-sdk'],
  ['@anthropic-ai/vertex-sdk', '@anthropic-ai/vertex-sdk'],
  ['@anthropic-ai/foundry-sdk', '@anthropic-ai/foundry-sdk'],
  ['@anthropic-ai/aws-sdk', '@anthropic-ai/aws-sdk'],
  ['@google/generative-ai', '@google/generative-ai'],
  ['@google-cloud/vertexai', '@google-cloud/vertexai'],
  ['@google/adk', '@google/adk'],
  ['genkit', 'genkit'],
  ['genkit/beta', 'genkit'],
  ['@genkit-ai/ai', '@genkit-ai/ai'],
  ['@aws-sdk/client-bedrock-runtime', '@aws-sdk/client-bedrock-runtime'],
  [
    '@aws-sdk/client-bedrock-agent-runtime',
    '@aws-sdk/client-bedrock-agent-runtime',
  ],
  ['@mistralai/mistralai', '@mistralai/mistralai'],
  ['cohere-ai', 'cohere-ai'],
  ['groq-sdk', 'groq-sdk'],
  ['together-ai', 'together-ai'],
  ['replicate', 'replicate'],
  ['@huggingface/inference', '@huggingface/inference'],
  ['@cerebras/cerebras_cloud_sdk', '@cerebras/cerebras_cloud_sdk'],
  ['@perplexity-ai/perplexity_ai', '@perplexity-ai/perplexity_ai'],
  ['@openrouter/sdk', '@openrouter/sdk'],
  ['@openrouter/agent', '@openrouter/agent'],
  ['@azure-rest/ai-inference', '@azure-rest/ai-inference'],
  ['@azure/openai', '@azure/openai'],
  ['@github/copilot-sdk', '@github/copilot-sdk'],
  ['@microsoft/copilot-sdk', '@microsoft/copilot-sdk'],
  ['@cursor/sdk', '@cursor/sdk'],
  ['@opencode-ai/sdk', '@opencode-ai/sdk'],
  ['@lmstudio/sdk', '@lmstudio/sdk'],
  ['beeai-framework/backend/chat', 'beeai-framework'],
  ['@strands-agents/sdk', '@strands-agents/sdk'],
  ['@voltagent/core', '@voltagent/core'],
  ['@inngest/agent-kit', '@inngest/agent-kit'],
  ['@copilotkit/runtime', '@copilotkit/runtime'],
  ['@browserbasehq/stagehand', '@browserbasehq/stagehand'],
  ['node-llama-cpp', 'node-llama-cpp'],
  ['@mlc-ai/web-llm', '@mlc-ai/web-llm'],
  ['@tanstack/ai', '@tanstack/ai'],
  ['portkey-ai', 'portkey-ai'],
  ['@instructor-ai/instructor', '@instructor-ai/instructor'],
  ['@ax-llm/ax', '@ax-llm/ax'],
  ['@boundaryml/baml', '@boundaryml/baml'],
];

describe('a package without rules in TypeScript and JavaScript', () => {
  it.each(IMPORTS)('names %s', (specifier, name) => {
    expect(named(`import { x } from '${specifier}';`)).toEqual([name]);
  });

  it('has a line here for every entry of the list', () => {
    const without = UNREAD_PACKAGES.filter(
      (entry) =>
        !IMPORTS.some(([, name]) =>
          entry.endsWith('/') ? name.startsWith(entry) : name === entry
        )
    );
    expect(without).toEqual([]);
  });

  it.each([
    ['a side effect only', "import '@langchain/openai';"],
    ['a re-export', "export { ChatOpenAI } from '@langchain/openai';"],
    ['an import while it runs', "const m = await import('@langchain/openai');"],
    ['a require', "const { ChatOpenAI } = require('@langchain/openai');"],
  ])('reads %s', (_, text) => {
    expect(named(text)).toEqual(['@langchain/openai']);
  });

  it('names each package once, in order', () => {
    const text = `import { Agent } from '@mastra/core/agent';
import { Mastra } from '@mastra/core';
import { ChatOpenAI } from '@langchain/openai';
`;
    expect(named(text)).toEqual(['@langchain/openai', '@mastra/core']);
  });

  it.each([
    [
      'types only',
      "import type { BaseMessage } from '@langchain/core/messages';",
    ],
    ['a longer name', "import x from 'langchain-lookalike';"],
    [
      'a longer name of a scoped package',
      "import x from '@tanstack/ai-notes';",
    ],
    ['a file of the project', "import x from './langchain';"],
    ['a path alias', "import x from '@/genkit';"],
    ['a package with rules', "import OpenAI from 'openai';"],
    ['a comment', "// import x from 'langchain';\nconst y = 1;"],
    ['a string', 'const s = "import x from \'langchain\'";'],
  ])('does not name %s', (_, text) => {
    expect(named(text)).toEqual([]);
  });
});

describe('a file with such a package in the report', () => {
  const limitsOf = async (files: Files) =>
    (await graphOf(files)).couldNotSee.filter((l) => /^\S+\.ts: /.test(l));
  const CHAIN = "import { ChatOpenAI } from '@langchain/openai';\n";

  it('is named, a test file is not', async () => {
    expect(
      await limitsOf({
        'src/a.ts': CHAIN,
        'src/a.test.ts': CHAIN,
      })
    ).toEqual([
      'src/a.ts: imports @langchain/openai, but no known call form was found',
    ]);
  });

  it('shares its line with a known SDK without a found call', async () => {
    expect(
      await limitsOf({ 'a.ts': `${CHAIN}import OpenAI from 'openai';\n` })
    ).toEqual([
      'a.ts: imports @langchain/openai, openai, but no known call form was found',
    ]);
  });

  it('is named beside the found or the unread call of another package', async () => {
    const openai = `${CHAIN}import OpenAI from 'openai';\nconst client = new OpenAI();\n`;
    const line =
      'a.ts: imports @langchain/openai, but no known call form was found';
    expect(
      await limitsOf({
        'a.ts': `${openai}await client.responses.create({});\n`,
      })
    ).toEqual([line]);
    expect(
      await limitsOf({ 'a.ts': `${openai}await client.images.generate({});\n` })
    ).toEqual(['a.ts: calls images.generate, which no rule reads', line]);
  });

  it('is in the graph once, with what it uses, in the order of the files', async () => {
    const { unreadAi } = await graphOf({
      'z.py': 'import pydantic_ai\nfrom langchain_openai import ChatOpenAI\n',
      'client.ts':
        "import OpenAI from 'openai';\nconst client = new OpenAI();\nexport const get = () => client;\n",
      'b.ts': "import { get } from './client';\nget().responses.create({});\n",
      'a.ts': `${CHAIN}import OpenAI from 'openai';\nnew OpenAI().images.generate({});\n`,
      'found.ts':
        "import OpenAI from 'openai';\nnew OpenAI().responses.create({});\n",
      'plain.ts': 'export const n = 1;\n',
    });
    expect(unreadAi).toEqual([
      { file: 'a.ts', names: ['@langchain/openai', 'images.generate'] },
      { file: 'b.ts', names: ['responses.create'] },
      { file: 'client.ts', names: ['openai'] },
      { file: 'z.py', names: ['langchain', 'pydantic-ai'] },
    ]);
  });
});

describe('an import that is used only as a type', () => {
  const limits = async (text: string) =>
    (await graphOf({ 'a.ts': text })).unreadAi;
  const IMPORT = "import { BaseMessage } from '@langchain/core/messages';\n";

  it.each([
    ['a parameter', 'export const last = (m: BaseMessage) => m.content;\n'],
    ['an alias', 'export type Messages = BaseMessage[];\n'],
    ['an interface', 'export interface Mine extends BaseMessage {}\n'],
    ['a class that implements it', 'class Mine implements BaseMessage {}\n'],
    ['a cast', 'export const m = JSON.parse("{}") as BaseMessage;\n'],
    ['the type of a class', 'let make: typeof BaseMessage | undefined;\n'],
    ['a type argument', 'export const all = new Map<string, BaseMessage>();\n'],
  ])('is not named for %s', async (_, use) => {
    expect(await limits(IMPORT + use)).toEqual([]);
  });

  it('is not named for a known SDK either', async () => {
    const text =
      "import OpenAI from 'openai';\nexport type Message = OpenAI.Chat.ChatCompletionMessageParam;\n";
    expect(await limits(text)).toEqual([]);
  });

  it.each([
    ['a class that extends it', 'class Mine extends BaseMessage {}\n'],
    [
      'a class that extends it with a type of its own',
      'class Mine extends BaseMessage<Text> {}\n',
    ],
    [
      'a check at run time',
      'export const is = (x) => x instanceof BaseMessage;\n',
    ],
    ['a new export', 'export { BaseMessage };\n'],
    ['an object', 'export const all = { BaseMessage };\n'],
    [
      'a type and a value',
      'export const make = (): BaseMessage => new BaseMessage();\n',
    ],
    ['no use at all', ''],
  ])('is named for %s', async (_, use) => {
    expect(await limits(IMPORT + use)).toEqual([
      { file: 'a.ts', names: ['@langchain/core'] },
    ]);
  });
});

describe('a use of `ai` that no rule reads', () => {
  const linesOf = async (text: string) =>
    (await graphOf({ 'a.ts': text })).couldNotSee.filter((l) =>
      l.startsWith('a.ts: ')
    );

  it.each([
    'ToolLoopAgent',
    'Experimental_Agent',
    'generateImage',
    'experimental_generateImage',
    'experimental_transcribe',
    'rerank',
  ])('names %s', async (name) => {
    const text = `import { ${name} as x, tool } from 'ai';\n`;
    expect(await linesOf(text)).toEqual([
      `a.ts: uses ${name} of ai, which no rule reads`,
    ]);
  });

  it('names it beside a call that was found, and in the graph', async () => {
    const graph = await graphOf({
      'a.ts':
        "import { generateText, ToolLoopAgent } from 'ai';\nawait generateText({});\nnew ToolLoopAgent({});\n",
    });
    expect(graph.touchpoints.map((t) => t.id)).toEqual(['a.ts#generateText:1']);
    expect(graph.unreadAi).toEqual([
      { file: 'a.ts', names: ['ToolLoopAgent'] },
    ]);
  });

  const HIDDEN = 'a.ts: imports ai, but no known call form was found';
  it.each([
    [
      'an import while it runs',
      "const { generateText } = await import('ai');\nawait generateText({});\n",
    ],
    [
      'a require that is wrapped',
      "const { generateText } = wrap(require('ai'));\ngenerateText({});\n",
    ],
    ['a re-export', "export { generateText } from 'ai';\n"],
    [
      'a namespace that is wrapped',
      "import * as ai from 'ai';\nconst { generateText } = wrap(ai);\ngenerateText({});\n",
    ],
    [
      'a function that is passed on',
      "import { generateText } from 'ai';\nexport const ask = traced(generateText);\n",
    ],
  ])('names the package for %s', async (_, text) => {
    expect(await linesOf(text)).toEqual([HIDDEN]);
  });

  it.each([
    [
      'a call that was found',
      "import { generateText } from 'ai';\ngenerateText({});\n",
    ],
    [
      'a call through a require',
      "const ai = require('ai');\nai.generateText({});\n",
    ],
    [
      'a call through a namespace',
      "import * as ai from 'ai';\nai.streamText({});\n",
    ],
    [
      'helpers that call no model',
      "import { convertToModelMessages, tool, stepCountIs } from 'ai';\ntool({});\n",
    ],
    ['types', "import type { ToolLoopAgent, UIMessage } from 'ai';\n"],
    [
      'types beside a helper',
      "import { type ToolLoopAgent, tool } from 'ai';\nexport const run = (agent: ToolLoopAgent) => tool({});\n",
    ],
  ])('is quiet about %s', async (_, text) => {
    expect(await linesOf(text)).toEqual([]);
  });
});

describe('the forms of Deno', () => {
  it.each([
    ['npm:langchain', 'langchain'],
    ['npm:@langchain/openai@1.2.0', '@langchain/openai'],
    ['npm:/@mastra/core@1/agent', '@mastra/core'],
    ['https://esm.sh/groq-sdk@1.1.1', 'groq-sdk'],
    ['https://esm.sh/@google/generative-ai', '@google/generative-ai'],
    // With rules, but none that knows this form.
    ['npm:openai@^6', 'openai'],
    ['jsr:@openai/openai', '@openai/openai'],
    [
      'https://esm.sh/@anthropic-ai/sdk@0.80.0?target=deno',
      '@anthropic-ai/sdk',
    ],
    ['npm:@google/genai', '@google/genai'],
    ['npm:ollama', 'ollama'],
    ['npm:ai@7', 'ai'],
  ])('names the package of %s', (specifier, name) => {
    expect(named(`import x from '${specifier}';\nx();`)).toEqual([name]);
  });

  it.each([
    'npm:zod@4',
    'npm:openai-mock',
    'jsr:@std/assert',
    'https://esm.sh/ai-notes@1',
    'https://example.com/openai',
  ])('does not name %s', (specifier) => {
    expect(named(`import x from '${specifier}';\nx();`)).toEqual([]);
  });
});
