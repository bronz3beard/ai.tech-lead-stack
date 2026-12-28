import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Ollama } from '../eval-model';
import { evalPrompts } from './eval';
import { promptCasesSchema, type PromptCase } from './grade';

const cases = promptCasesSchema.parse(
  JSON.parse(
    readFileSync(path.join(__dirname, 'cases/hr-jd-drafter.json'), 'utf8')
  )
);
/** An Ollama that has one model, which is loaded. */
const TABLES: Record<string, string> = {
  ls: 'NAME        ID    SIZE      MODIFIED\nsmall:4b    a     3.3 GB    1 day ago\n',
  ps: 'NAME        ID    SIZE    PROCESSOR    CONTEXT    UNTIL\nsmall:4b    a     3 GB    100% GPU     32768      Forever\n',
  show: '  Model\n    parameters    4.2B\n  Capabilities\n    completion\n',
};
const run: Ollama = ([verb]) => TABLES[verb] ?? null;

const saved = process.env;
let calls: { url: string; body: string }[];
/** Stands in for every model, here and in the cloud; `say` gives its answer. */
function answerWith(say: (c: PromptCase) => string) {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const body = String(init?.body);
    calls.push({ url: String(url), body });
    const asked = cases.find((c) => body.includes(JSON.stringify(c.input)))!;
    return Response.json({
      id: 'r',
      created_at: 0,
      model: 'small:4b',
      output: [
        {
          type: 'message',
          role: 'assistant',
          id: 'm',
          content: [{ type: 'output_text', text: say(asked), annotations: [] }],
        },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  });
}
beforeEach(() => {
  calls = [];
  // A key for every cloud: --model must win over all of them.
  const keys = {
    ANTHROPIC_API_KEY: 'x',
    GEMINI_API_KEY: 'x',
    OPENAI_API_KEY: 'x',
  };
  process.env = { ...saved, ...keys, OLLAMA_HOST: 'localhost:11434' };
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  process.env = saved;
  jest.restoreAllMocks();
});
const one = (model: string) => ['--prompt', 'hr-jd-drafter', '--model', model];

it('--model sends every case to the local model only, even with every key set', async () => {
  answerWith((c) => c.good[0]);
  expect(await evalPrompts(one('small:4b'), run)).toBe(0);
  expect(calls.map((c) => new URL(c.url).host)).toEqual(
    cases.map(() => 'localhost:11434')
  );
});

it('--model with an unknown name stops, and never takes a cloud model instead', async () => {
  answerWith((c) => c.good[0]);
  await expect(evalPrompts(one('nope'), run)).rejects.toThrow('small:4b');
  expect(calls).toEqual([]);
});

it('sends the prompt without its frontmatter, with thinking off', async () => {
  answerWith((c) => c.good[0]);
  await evalPrompts(one('small:4b'), run);
  const { input, reasoning } = JSON.parse(calls[0].body);
  expect(input[0]).toMatchObject({ role: 'system' });
  expect(input[0].content).not.toMatch(/^---/);
  expect(reasoning).toEqual({ effort: 'none' });
});

it('counts the cases that fail and shows the answer', async () => {
  answerWith((c) => (c.id === 'years' ? c.bad[0] : c.good[0]));
  expect(await evalPrompts(one('small:4b'), run)).toBe(1);
  const said = jest.mocked(console.log).mock.calls.join('\n');
  expect(said).toMatch(/PASS hr-jd-drafter\/all-musts/);
  expect(said).toMatch(/FAIL hr-jd-drafter\/years not allowed/);
  expect(said).toContain('15+ years of React required.');
});

it.each([
  ['a prompt that has no cases: nothing measured is not a pass', 'hr-jd'],
  ['an empty name, which would run and pay for every case', ''],
])('stops at %s', async (_label, prompt) => {
  answerWith((c) => c.good[0]);
  await expect(
    evalPrompts(['--prompt', prompt, '--model', 'small:4b'], run)
  ).rejects.toThrow('hr-jd-drafter');
  expect(calls).toEqual([]);
});
