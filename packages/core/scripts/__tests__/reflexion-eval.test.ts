import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runnerFromEnv } from '../../src/lib/ai/reflexion/providers-env';
import type { Ollama } from '../eval-model';
import { evaluatePlans } from '../reflexion-eval';

jest.mock('../../src/lib/ai/reflexion/providers-env', () => {
  const actual = jest.requireActual('../../src/lib/ai/reflexion/providers-env');
  return { ...actual, runnerFromEnv: jest.fn(actual.runnerFromEnv) };
});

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

const localAnswer = (text: string) =>
  Response.json({
    id: 'r',
    created_at: 0,
    model: 'small:4b',
    output: [
      {
        type: 'message',
        role: 'assistant',
        id: 'm',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 1, output_tokens: 1 },
  });
const claudeAnswer = (text: string) =>
  Response.json({
    id: 'r',
    type: 'message',
    role: 'assistant',
    model: 'claude',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: 1 },
  });
/** JSON, but not a critique. */
const MALFORMED = JSON.stringify({ verdict: 'looks fine' });
const LOCAL = 'localhost:11434';
const CLAUDE = 'api.anthropic.com';

const saved = process.env;
let root: string;
let asked: string[];
let answer: (host: string) => Response;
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
    'ANTHROPIC_BASE_URL',
    'GEMINI_API_KEY',
    'GITHUB_ACTIONS',
    'OLLAMA_HOST',
    'TEST_SWAP_MATRIX',
  ])
    delete process.env[name];
  asked = [];
  answer = () => localAnswer(CRITIQUE);
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const { host } = new URL(String(url));
    asked.push(host);
    return answer(host);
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

/** Changes the plan in the copy and returns its file name. */
function changePlan(id: string, change: (text: string) => string): string {
  const folder = path.join(root, 'defect-library/plans');
  const name = readdirSync(folder).find((f) => f.startsWith(id))!;
  const file = path.join(folder, name);
  const text = readFileSync(file, 'utf8');
  const changed = change(text);
  expect(changed).not.toBe(text);
  writeFileSync(file, changed);
  return name;
}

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

it('leaves out the held-out plans, and --case still runs one', async () => {
  await evaluatePlans([], noOllama);
  const ids = report().map((r: { id: string }) => r.id);
  const folder = path.join(root, 'defect-library/plans');
  const heldOut = readdirSync(folder)
    .filter((f) =>
      /^heldOut:/m.test(readFileSync(path.join(folder, f), 'utf8'))
    )
    .map((f) => f.slice(0, 6));
  expect(heldOut).toHaveLength(6);
  expect(ids.filter((id: string) => heldOut.includes(id))).toEqual([]);
  // Their checks without a model hold.
  for (const id of heldOut) {
    expect(await evaluatePlans(['--case', id], noOllama)).toBe(0);
    expect(report()).toMatchObject([{ id, errors: [] }]);
  }
});

it('says that a spare model graded, and not the model it stood in for', async () => {
  const { runnerFromEnv: real } = jest.requireActual<
    typeof import('../../src/lib/ai/reflexion/providers-env')
  >('../../src/lib/ai/reflexion/providers-env');
  jest
    .mocked(runnerFromEnv)
    .mockImplementationOnce((o) => ({ ...real(o), wasDegraded: () => true }));
  await evaluatePlans(['--case', 'DL-007', '--auto-escalate'], withOllama);
  expect(warned()).toContain('A spare model graded, but it has no record in');
  expect(warned()).not.toContain('small:4b graded');
});

it.each(['--json', '--auto-escalate'])(
  'warns when the model that graded was never measured (%s)',
  async (flag) => {
    const args = ['--case', 'DL-007', flag];
    const file = path.join(root, '.ai/judge-calibration.json');
    const notMeasured = 'small:4b graded, but it has no record in';
    expect(await evaluatePlans(args, withOllama)).toBe(0);
    expect(warned()).toContain(notMeasured);

    cpSync(
      path.join(__dirname, '../../../../.ai/judge-calibration.json'),
      file
    );
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, text.replace('qwen4:35b-a3b', 'small:4b'));
    jest.mocked(console.warn).mockClear();
    expect(await evaluatePlans(args, withOllama)).toBe(0);
    expect(warned()).not.toContain(notMeasured);
  }
);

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
  changePlan('DL-008', (text) =>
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

describe('a broken test plan stops the run before any model is asked', () => {
  let said: jest.SpyInstance;
  beforeEach(() => {
    said = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  const errors = () => said.mock.calls.join('\n');

  it.each([
    ['no title', /^title: .*\n/m, '', 'title'],
    ['a word for a number', /Score: 6/, 'Score: six', 'expected.maxOverall'],
    ['a mistyped rule', /maxOverallScore/, 'maxScore', 'maxScore'],
    ['a mistyped pillar', /atomicBatches: 6/, 'atomicBatch: 6', 'atomicBatch'],
    ['no expected', /^expected:[^]*?(?=^---)/m, '', 'expected'],
    ['YAML that cannot be read', /^title: /m, 'title: [', 'cannot be read'],
  ])('%s', async (_, find, put, field) => {
    const name = changePlan('DL-001', (text) => text.replace(find, put));
    expect(await evaluatePlans([], withOllama)).toBe(1);
    expect(asked).toEqual([]);
    expect(errors()).toContain(name);
    expect(errors()).toContain(field);
  });

  it('every broken plan is named, not only the first', async () => {
    const names = ['DL-001', 'DL-012'].map((id) =>
      changePlan(id, (text) => text.replace(/^class: .*\n/m, ''))
    );
    expect(await evaluatePlans([], withOllama)).toBe(1);
    for (const name of names) expect(errors()).toContain(name);
  });

  it('--case does not stop on another plan that cannot be read', async () => {
    changePlan('DL-001', (text) => text.replace(/^title: /m, 'title: ['));
    expect(await evaluatePlans(['--case', 'DL-007'], withOllama)).toBe(0);
    expect(await evaluatePlans(['--case', 'DL-001'], withOllama)).toBe(1);
    expect(asked).toEqual([LOCAL]);
  });

  it('a key this script does not know is allowed at the top', async () => {
    changePlan('DL-007', (text) => text.replace(/^id:/m, 'note: x\nid:'));
    expect(await evaluatePlans(['--case', 'DL-007'], withOllama)).toBe(0);
    expect(asked).toEqual([LOCAL]);
  });
});

describe('an answer that is not a critique', () => {
  it.each([
    ['a local model', {}, LOCAL, localAnswer],
    [
      'Claude, and Gemini is not asked',
      { ANTHROPIC_API_KEY: 'x', GEMINI_API_KEY: 'x' },
      CLAUDE,
      claudeAnswer,
    ],
  ])('fails the plan: %s', async (_, env, host, reply) => {
    Object.assign(process.env, env);
    answer = () => reply(MALFORMED);
    expect(await evaluatePlans(['--case', 'DL-007'], withOllama)).toBe(1);
    expect(asked).toEqual([host, host]);
    expect(out()).toContain('0 passed, 1 failed, 0 not graded.');
    expect(warned()).not.toContain('not graded');
    expect(report()).toMatchObject([
      {
        graded: false,
        success: false,
        errors: [expect.stringContaining('did not fit')],
      },
    ]);
  });

  it('counts when the second answer fits', async () => {
    answer = () => localAnswer(asked.length === 1 ? MALFORMED : CRITIQUE);
    expect(await evaluatePlans(['--case', 'DL-007'], withOllama)).toBe(0);
    expect(asked).toEqual([LOCAL, LOCAL]);
  });

  it.each([
    ['a local model', {}, LOCAL, localAnswer],
    [
      'Claude, and Gemini is not asked',
      { ANTHROPIC_API_KEY: 'x', GEMINI_API_KEY: 'x' },
      CLAUDE,
      claudeAnswer,
    ],
  ])(
    'fails when the second call has no credit: %s',
    async (_, env, host, reply) => {
      Object.assign(process.env, env);
      answer = () =>
        asked.length === 1
          ? reply(MALFORMED)
          : Response.json(
              {
                type: 'error',
                error: { type: 'x', message: 'credit balance' },
              },
              { status: 400 }
            );
      expect(await evaluatePlans(['--case', 'DL-007'], withOllama)).toBe(1);
      expect(asked).toEqual([host, host]);
    }
  );

  it('fails with --auto-escalate too', async () => {
    answer = () => localAnswer(MALFORMED);
    const args = ['--case', 'DL-007', '--auto-escalate'];
    expect(await evaluatePlans(args, withOllama)).toBe(1);
    expect(asked).toEqual([LOCAL, LOCAL]);
    expect(out()).toContain('0 passed, 1 failed, 0 not graded.');
    expect(report()[0].errors.join()).toContain('did not fit');
  });

  it('the other plans still run and the report is written', async () => {
    // The first plan gets two malformed answers.
    answer = () => localAnswer(asked.length <= 2 ? MALFORMED : CRITIQUE);
    expect(await evaluatePlans([], withOllama)).toBe(1);
    expect(report().length).toBeGreaterThan(1);
    expect(asked).toHaveLength(report().length + 1);
    const row = (id: string) =>
      report().find((r: { id: string }) => r.id === id);
    expect(row('DL-001').errors.join()).toContain('did not fit');
    expect(row('DL-007')).toMatchObject({ success: true });
  });
});

it.each([
  ['overloaded', () => new Response('busy', { status: 503 })],
  [
    'not reachable',
    () =>
      Promise.reject(
        new TypeError('fetch failed', { cause: new Error('ECONNREFUSED') })
      ),
  ],
])('a plan is not graded by a cloud model that is %s', async (_, reply) => {
  process.env.ANTHROPIC_API_KEY = 'x';
  answer = reply as () => Response;
  // The SDK waits between its own tries.
  jest.useFakeTimers();
  const run = evaluatePlans(['--case', 'DL-007'], noOllama);
  const code = expect(run).resolves.toBe(0);
  await jest.advanceTimersByTimeAsync(60_000);
  jest.useRealTimers();
  await code;
  expect(asked.length).toBeGreaterThan(1);
  expect(out()).toContain('0 passed, 0 failed, 1 not graded.');
});
