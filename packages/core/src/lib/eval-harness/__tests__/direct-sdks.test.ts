import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runHarness } from '../run-harness';
import { ladderV1, SCHEMAS } from './fixtures/inputs';

const OPENAI = "import OpenAI from 'openai';\nconst client = new OpenAI();\n";

/** The graph of a small repository, for calls made straight to an SDK. */
async function graphOf(files: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'eh-direct-'));
  try {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), `${text}${SCHEMAS}`);
    }
    const now = new Date('2026-12-24T00:00:00Z');
    return await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const ids = (graph: Awaited<ReturnType<typeof graphOf>>) =>
  graph.touchpoints.map((t) => t.id);
const unseen = (graph: Awaited<ReturnType<typeof graphOf>>) =>
  graph.couldNotSee.filter((l) => /openai|ollama|client/.test(l));

describe('direct SDK calls in the graph', () => {
  it('reports each call once in a file that also uses `ai`', async () => {
    const graph = await graphOf({
      'a.ts': `import { embed, generateText } from 'ai';
import ollama from 'ollama';
${OPENAI}await ollama.embed({});
await embed({});
await client.responses.create({});
await generateText({});
`,
    });
    expect(ids(graph)).toEqual([
      'a.ts#embed:1',
      'a.ts#embed:2',
      'a.ts#responses.create:1',
      'a.ts#generateText:1',
    ]);
    expect(graph.touchpoints.map((t) => t.provider.name)).toEqual([
      'ollama',
      'unknown',
      'openai',
      'unknown',
    ]);
    expect(unseen(graph)).toEqual([]);
  });

  it('gives CL-TYPE for a schema on the parsed text, not for JSON.parse', async () => {
    const call = (after: string) => `${OPENAI}export async function f(input) {
  const r = await client.responses.create({ input });
  return ${after};
}
`;
    const present = async (after: string) =>
      (await graphOf({ 'a.ts': call(after) })).touchpoints[0].present;
    expect(await present('Schema.parse(JSON.parse(r.output_text))')).toEqual([
      'CL-TYPE',
    ]);
    expect(await present('JSON.parse(r.output_text)')).toEqual([]);
  });

  it.each([
    "Schema.parse(JSON.parse(r.output_text ?? '{}'))",
    "Schema.parse(JSON.parse(r.output_text || '{}'))",
    "Schema.parse(JSON.parse(r.ok ? r.output_text : '{}'))",
  ])('gives CL-TYPE through a fallback: %s', async (after) => {
    const graph = await graphOf({
      'a.ts': `${OPENAI}export async function f(input) {
  const r = await client.responses.create({ input });
  return ${after};
}`,
    });
    expect(graph.touchpoints[0].present).toEqual(['CL-TYPE']);
  });

  it.each([
    ['a parameter', '(format?: any) =>', '{ text: { format } }'],
    ['a field of one', '(o: any) =>', '{ text: { format: o.schema } }'],
    [
      'a function that is no known helper',
      '(o: any) =>',
      '{ text: { format: getFormat(o) } }',
    ],
    [
      'an option that is deleted',
      '() => { const p: any = { text: { format: { schema } } }; delete p.text; return',
      'p',
    ],
    ['options passed in', '(params: any) =>', 'params'],
    ['a spread that is passed in', '(o: any) =>', '{ ...o, input: "x" }'],
    [
      'options changed later',
      '() => { const p: any = {}; p.text = T; return',
      'p',
    ],
  ])('marks the schema unknown for %s', async (_label, open, options) => {
    const close = open.includes('{') ? '; }' : ';';
    // `subprocess`-like blast, so that CL-TYPE is required.
    const graph = await graphOf({
      'a.ts': `import 'node:child_process';\n${OPENAI}export const f = ${open} client.responses.create(${options})${close}`,
    });
    const [t] = graph.touchpoints;
    expect(t.present).toEqual([]);
    expect(t.unknown).toContain('control:CL-TYPE');
    expect(graph.gaps.map((g) => g.requirement)).not.toContain('CL-TYPE');
  });

  it.each([
    'client.chat.completions.create({ input })',
    'completions.create({ input })',
    'create({ input })',
  ])('gives CL-TYPE for a parse of %s', async (call) => {
    const graph = await graphOf({
      'a.ts': `${OPENAI}const completions = client.chat.completions;
const create = completions.create.bind(completions);
export async function f(input) {
  const r = await ${call};
  return Schema.parse(JSON.parse(r.choices[0].message.content ?? '{}'));
}`,
    });
    expect(graph.touchpoints.map((t) => [t.callee, t.present])).toEqual([
      ['chat.completions.create', ['CL-TYPE']],
    ]);
  });

  it.each([
    ['./schemas', ['CL-TYPE']],
    ['fast-qs', []],
  ])('reads `qs.parse` by where `qs` comes from: %s', async (from, present) => {
    const graph = await graphOf({
      'a.ts': `import { qs } from '${from}';\n${OPENAI}const r = await client.responses.create({});\nqs.parse(r.output_text);`,
      'schemas.ts': "import { z } from 'zod';\nexport const qs = z.object({});",
    });
    expect(graph.touchpoints[0].present).toEqual(present);
  });

  it('marks the schema unknown on a resource held in a const', async () => {
    const graph = await graphOf({
      'a.ts': `import 'node:child_process';\n${OPENAI}const completions = client.chat.completions;
export const f = (fmt?: any) => completions.create({ response_format: fmt });`,
    });
    expect(graph.touchpoints[0].unknown).toContain('control:CL-TYPE');
  });

  it('ends on code that names itself, or repeats itself many times', async () => {
    const chain = (first: string, next: (i: number) => string) =>
      [first, ...Array.from({ length: 40 }, (_, i) => next(i))].join('\n');
    const { user } = process.cpuUsage();
    const graph = await graphOf({
      'a.ts': `${OPENAI}const p = { ...p, model: 'm' };
const x = { ...y }; const y = { ...x };
const g = ok ? g : g;
${chain('const a0 = {};', (i) => `const a${i + 1} = { ...a${i}, ...a${i} };`)}
${chain('const b0 = T;', (i) => `const b${i + 1} = ok ? b${i} : b${i};`)}
const r = await client.responses.create(p);
client.responses.create(x);
client.responses.create(a40);
client.responses.create({ text: { format: g } });
client.responses.create({ text: { format: b40 } });
${chain('const c0 = r.output_text;', (i) => `const c${i + 1} = ${Array(60).fill(`c${i}`).join(' ?? ')};`)}
${chain("const d0 = 'x';", (i) => `const d${i + 1} = d${i} ${"?? 'y' ".repeat(i < 5 ? 400 : 1)};`)}
Schema.parse(d5);
const big = ${Array(1200).fill('x').join(' ?? ')};
${'Schema.parse(c5); Schema.parse(big);'.repeat(4000)}`,
    });
    expect(graph.touchpoints).toHaveLength(5);
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(5_000_000);
  }, 30_000);

  it('asks for a schema when the output is only JSON', async () => {
    const graph = await graphOf({
      'a.ts': `${OPENAI}client.chat.completions.create({ response_format: { type: 'json_object' } });`,
    });
    expect(graph.gaps.map((g) => g.requirement)).toEqual(['CL-TYPE']);
  });

  it('reads the input budget of each SDK, and no network retry', async () => {
    const graph = await graphOf({
      'a.ts': `import OpenAI from 'openai';
import ollama from 'ollama';
const client = new OpenAI({ maxRetries: 5 });
async function f(text) {
  const input = truncateToTokens(text, 4000);
  await client.responses.create({ input }, { maxRetries: 3 });
  await ollama.chat({ options: { num_ctx: 8192 } });
  await ollama.generate({ prompt: text });
}`,
    });
    expect(
      graph.touchpoints.map((t) => [t.callee, t.hasContextBudget, t.hasRetry])
    ).toEqual([
      ['responses.create', true, false],
      ['chat', true, false],
      ['generate', false, false],
    ]);
  });

  it('counts a client’s address as a setting, not a touchpoint', async () => {
    const client = `import OpenAI from 'openai';
const baseURL = 'http://localhost:11434/v1';
export const client = new OpenAI({ baseURL });
`;
    const graph = await graphOf({
      'lib/openai.ts': client,
      'a.ts':
        "import { client } from './lib/openai';\nclient.responses.create({});\n",
    });
    expect(ids(graph)).toEqual(['a.ts#responses.create:1']);
    expect(graph.touchpoints[0].provider.locality).toBe('local');
    expect(unseen(graph)).toEqual([]);
  });

  it('names a file whose client cannot be traced', async () => {
    const graph = await graphOf({
      'lib/openai.ts': `${OPENAI}export const get = () => client;\n`,
      'a.ts':
        "import { get } from './lib/openai';\nget().responses.create({});\n",
    });
    expect(ids(graph)).toEqual([]);
    expect(unseen(graph)).toEqual([
      'a.ts: calls responses.create on a client that could not be traced',
      'lib/openai.ts: imports openai, but no known call form was found',
    ]);
  });
});
