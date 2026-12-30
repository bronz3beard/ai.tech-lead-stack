import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JUDGE_MODEL, measureCritic } from '../critic-labels';
import type { Ollama } from '../eval-model';

/** An Ollama that has one model, which is loaded. */
const TABLES: Record<string, string> = {
  ls: 'NAME        ID    SIZE      MODIFIED\nsmall:4b    a     3.3 GB    1 day ago\n',
  ps: 'NAME        ID    SIZE    PROCESSOR    CONTEXT    UNTIL\nsmall:4b    a     3 GB    100% GPU     32768      Forever\n',
  show: '  Model\n    parameters    4.2B\n  Capabilities\n    completion\n',
};
const run: Ollama = ([verb]) => TABLES[verb] ?? null;
/** A critic that lets every plan pass. */
const LETS_PASS = JSON.stringify({
  gstackDiagnosis: 9,
  atomicBatches: 9,
  productionEthos: 9,
  modernWeb: 9,
  score: 9,
  passed: true,
  actionableFix: '',
});

/** A calibration file with no record yet: valid, and easy to recognise. */
const OLD = '{"version":1,"records":[]}';

const saved = process.env;
let root: string;
let critique: string;
let calls: { url: string; body: { model: string; reasoning?: unknown } }[];
beforeEach(() => {
  critique = LETS_PASS;
  // The run writes into this copy, never into the repository.
  root = mkdtempSync(path.join(os.tmpdir(), 'critic-eval-'));
  cpSync(
    path.join(__dirname, '../../../../defect-library/plans'),
    path.join(root, 'defect-library/plans'),
    { recursive: true }
  );
  process.env = {
    ...saved,
    TECH_LEAD_STACK_ROOT: root,
    ANTHROPIC_API_KEY: 'x',
  };
  delete process.env.OLLAMA_HOST;
  calls = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const usage = { input_tokens: 1, output_tokens: 1 };
    return Response.json(
      String(url).endsWith('/messages')
        ? {
            type: 'message',
            id: 'm',
            model: JUDGE_MODEL,
            content: [{ type: 'text', text: critique }],
            stop_reason: 'end_turn',
            usage,
          }
        : {
            id: 'r',
            created_at: 0,
            model: 'small:4b',
            output: [
              {
                type: 'message',
                role: 'assistant',
                id: 'm',
                content: [
                  { type: 'output_text', text: critique, annotations: [] },
                ],
              },
            ],
            usage,
          }
    );
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  process.env = saved;
  jest.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});
const said = () => jest.mocked(console.log).mock.calls.join('\n');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const record = () => JSON.parse(read('.ai/judge-calibration.json')).records[0];

it('--model asks the local model only, even with a key, and writes what it said', async () => {
  await measureCritic(['--model', 'small:4b', '--runs', '1'], run);
  expect(calls).toHaveLength(16);
  for (const { url, body } of calls) {
    expect(new URL(url).host).toBe('localhost:11434');
    expect(body.reasoning).toEqual({ effort: 'none' });
  }
  const rows = read('defect-library/critic-labels/small-4b.jsonl').trim();
  expect(rows.split('\n')).toHaveLength(16);
  expect(JSON.parse(rows.split('\n')[0])).toEqual({
    id: 'DL-001',
    run: 1,
    human: false,
    judge: true,
  });
  expect(record()).toMatchObject({
    modelId: 'small:4b',
    chosenAtRun: true,
    labelsFile: 'defect-library/critic-labels/small-4b.jsonl',
  });
  expect(said()).toMatch(
    /small:4b is right on 6 of 16 plans. Wrong on: DL-001, /
  );
});

it.each([
  { model: 'small:4b', args: ['--model', 'small:4b'] },
  { model: JUDGE_MODEL, args: [] },
])(
  'counts a "no" with a high score of $model as the loop does',
  async (row) => {
    critique = JSON.stringify({
      ...JSON.parse(LETS_PASS),
      score: 8.5,
      passed: false,
    });
    await measureCritic([...row.args, '--runs', '1'], run);
    expect(said()).toContain(`${row.model} is right on 6 of 16 plans.`);
  }
);

it('asks three times about each plan, and says so before the first call', async () => {
  await measureCritic(['--model', 'small:4b'], run);
  expect(calls).toHaveLength(48);
  expect(said()).toContain('16 plans, 3 runs: 48 calls to small:4b');
  const rows = read('defect-library/critic-labels/small-4b.jsonl').trim();
  expect(rows.split('\n')).toHaveLength(48);
  expect(said()).toContain('small:4b is right on 6 of 16 plans.');
  expect(said()).toContain('lets 100% of the bad ones pass (false accepts)');
  expect(said()).toContain('On held-out answers');
  expect(said()).toContain('it said the same each time for 100% of them');
});

it('says that calls with a key cost money', async () => {
  await measureCritic(['--runs', '1'], run);
  expect(said()).toContain('16 plans, 1 run: 16 calls');
  expect(said()).toContain('This costs money.');
});

it.each(['0', '-1', '1.5', 'x', ''])(
  '--runs %p stops before the first call',
  async (runs) => {
    await expect(measureCritic([`--runs=${runs}`], run)).rejects.toThrow(
      '--runs needs a whole number'
    );
    expect(calls).toEqual([]);
  }
);

it('--model with an unknown name stops: no call, nothing written', async () => {
  await expect(measureCritic(['--model', 'nope'], run)).rejects.toThrow(
    'small:4b'
  );
  expect(calls).toEqual([]);
  expect(existsSync(path.join(root, '.ai'))).toBe(false);
});

it('a run that breaks off keeps the old measurement', async () => {
  await measureCritic(['--model', 'small:4b'], run);
  const files = [
    '.ai/judge-calibration.json',
    'defect-library/critic-labels/small-4b.jsonl',
  ];
  for (const file of files) writeFileSync(path.join(root, file), OLD);
  const answer = jest.mocked(fetch).getMockImplementation()!;
  let asked = 0;
  jest
    .mocked(fetch)
    .mockImplementation(async (...args) =>
      ++asked < 4 ? answer(...args) : new Response('no', { status: 400 })
    );
  await expect(measureCritic(['--model', 'small:4b'], run)).rejects.toThrow();
  expect(asked).toBe(4);
  expect(files.map(read)).toEqual([OLD, OLD]);
});

it('stops before the first call when the calibration file is broken', async () => {
  await measureCritic(['--model', 'small:4b'], run);
  const labels = 'defect-library/critic-labels/small-4b.jsonl';
  writeFileSync(path.join(root, '.ai/judge-calibration.json'), '{ nope');
  writeFileSync(path.join(root, labels), OLD);
  calls = [];
  await expect(measureCritic(['--model', 'small:4b'], run)).rejects.toThrow(
    '.ai/judge-calibration.json'
  );
  expect(calls).toEqual([]);
  expect(read(labels)).toBe(OLD);
});

it('with a key it asks the model the record names', async () => {
  await measureCritic([], run);
  expect(new Set(calls.map((c) => c.body.model))).toEqual(
    new Set([JUDGE_MODEL])
  );
  expect(record().modelId).toBe(JUDGE_MODEL);
  expect(record()).not.toHaveProperty('chosenAtRun');
});

it('without a key and without Ollama it writes nothing and does not fail', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  await measureCritic([], () => null);
  expect(calls).toEqual([]);
  expect(existsSync(path.join(root, '.ai'))).toBe(false);
});
