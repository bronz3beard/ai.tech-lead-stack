import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Ollama } from '../eval-model';
import { evaluatePlans } from '../reflexion-eval';

/** An Ollama that has one model, which is loaded. */
const TABLES: Record<string, string> = {
  ls: 'NAME        ID    SIZE      MODIFIED\nsmall:4b    a     3.3 GB    1 day ago\n',
  ps: 'NAME        ID    SIZE    PROCESSOR    CONTEXT    UNTIL\nsmall:4b    a     3 GB    100% GPU     32768      Forever\n',
  show: '  Model\n    parameters    4.2B\n  Capabilities\n    completion\n',
};
const withOllama: Ollama = ([verb]) => TABLES[verb] ?? null;
const noOllama: Ollama = () => null;

/** A critic that finds nothing wrong: right about DL-007, wrong about DL-001. */
const CRITIQUE = JSON.stringify({
  gstackDiagnosis: 9,
  atomicBatches: 9,
  productionEthos: 9,
  modernWeb: 9,
  score: 9,
  passed: true,
  actionableFix: '',
});

const saved = process.env;
let root: string;
let asked: string[];
let answer: () => Response;
beforeEach(() => {
  // The run writes its report into this copy, never into the repository.
  root = mkdtempSync(path.join(os.tmpdir(), 'reflexion-eval-'));
  cpSync(
    path.join(__dirname, '../../../../defect-library/plans'),
    path.join(root, 'defect-library/plans'),
    { recursive: true }
  );
  process.env = { ...saved, TECH_LEAD_STACK_ROOT: root };
  for (const name of [
    'ANTHROPIC_API_KEY',
    'GEMINI_API_KEY',
    'GITHUB_ACTIONS',
    'OLLAMA_HOST',
    'TEST_SWAP_MATRIX',
  ])
    delete process.env[name];
  asked = [];
  answer = () =>
    Response.json({
      id: 'r',
      created_at: 0,
      model: 'small:4b',
      output: [
        {
          type: 'message',
          role: 'assistant',
          id: 'm',
          content: [{ type: 'output_text', text: CRITIQUE, annotations: [] }],
        },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    asked.push(new URL(String(url)).host);
    return answer();
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  process.env = saved;
  jest.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});
const out = () => jest.mocked(console.log).mock.calls.join('\n');
const warned = () => jest.mocked(console.warn).mock.calls.join('\n');
const report = () =>
  JSON.parse(
    readFileSync(path.join(root, 'defect-library/report.json'), 'utf8')
  );

it('without a key and without Ollama no row is a pass, and it says so', async () => {
  expect(await evaluatePlans([], noOllama)).toBe(0);
  expect(asked).toEqual([]);
  expect(out()).toContain('0 passed, 0 failed, 12 not graded.');
  expect(out()).not.toContain('✅');
  expect(warned()).toContain('no API key is set');
  expect(warned()).toContain(
    'Warning: 12 of 12 plans were not graded: no model judged them, so this run does not show that the critic works.'
  );
  for (const row of report())
    expect(row).toMatchObject({ graded: false, success: false });
});

it('in GitHub Actions the warning is an annotation', async () => {
  process.env.GITHUB_ACTIONS = 'true';
  expect(await evaluatePlans([], noOllama)).toBe(0);
  expect(warned()).toMatch(/^::warning::12 of 12 plans were not graded/m);
});

it('without a key the strongest model in Ollama grades', async () => {
  const code = await evaluatePlans(['--case', 'DL-007'], withOllama);
  expect(warned()).toContain('no API key is set');
  expect(asked).toEqual(['localhost:11434']);
  expect(code).toBe(0);
  expect(out()).toContain('1 passed, 0 failed, 0 not graded.');
  expect(report()).toMatchObject([
    { id: 'DL-007', graded: true, success: true },
  ]);

  expect(await evaluatePlans(['--case', 'DL-001'], withOllama)).toBe(1);
  expect(out()).toContain('0 passed, 1 failed, 0 not graded.');
});

it('--auto-escalate stays on the model in Ollama too', async () => {
  const args = ['--case', 'DL-007', '--auto-escalate'];
  expect(await evaluatePlans(args, withOllama)).toBe(0);
  expect(new Set(asked)).toEqual(new Set(['localhost:11434']));
  expect(out()).toContain('1 passed, 0 failed, 0 not graded.');
});

it.each([
  ['a cloud model that has no credit', { ANTHROPIC_API_KEY: 'x' }, noOllama],
  ['a local model that fails', {}, withOllama],
])('a plan is not graded by %s', async (_, env, run) => {
  Object.assign(process.env, env);
  answer = () =>
    Response.json(
      { type: 'error', error: { type: 'x', message: 'credit balance' } },
      { status: 400 }
    );
  expect(await evaluatePlans(['--case', 'DL-007'], run)).toBe(0);
  expect(asked.length).toBeGreaterThan(0);
  expect(out()).toContain('0 passed, 0 failed, 1 not graded.');
  expect(warned()).toContain('1 of 1 plans were not graded');
});

it('--json prints JSON alone', async () => {
  await evaluatePlans(['--json', '--case', 'DL-007'], noOllama);
  expect(JSON.parse(out())).toMatchObject([{ id: 'DL-007', graded: false }]);
});

it('a check that needs no model still fails the run', async () => {
  const file = path.join(root, 'defect-library/plans');
  const { readdirSync, writeFileSync } = jest.requireActual('node:fs');
  const [name] = readdirSync(file).filter((f: string) => /^DL-008/.test(f));
  const text = readFileSync(path.join(file, name), 'utf8');
  writeFileSync(
    path.join(file, name),
    text.replace(
      /expectedStructuralPass: false/,
      'expectedStructuralPass: true'
    )
  );
  expect(await evaluatePlans(['--case', 'DL-008'], noOllama)).toBe(1);
  expect(out()).toContain('0 passed, 1 failed, 0 not graded.');
});

it('--model with an unknown name stops, and the names are listed', async () => {
  await expect(evaluatePlans(['--model', 'nope'], withOllama)).rejects.toThrow(
    'small:4b'
  );
  expect(asked).toEqual([]);
});

it.each(['--case', '--model'])(
  '%s without a value stops before any plan is judged',
  async (flag) => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await evaluatePlans([flag], withOllama)).toBe(1);
    expect(await evaluatePlans([flag, '--json'], withOllama)).toBe(1);
    expect(error).toHaveBeenCalledWith(`${flag} needs a value.`);
    expect(asked).toEqual([]);
  }
);
