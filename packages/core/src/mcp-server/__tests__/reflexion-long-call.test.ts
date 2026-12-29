/** @jest-environment node */
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ReflexionRunner } from '../../lib/ai/reflexion/engine';
import type { Critique } from '../../lib/ai/reflexion/schema';
import { FileStateStore } from '../../lib/ai/reflexion/state-store';
import { ReflexionHandlers } from '../handlers/reflexion';
import { ANSWER_WITHIN_MS, PROGRESS_EVERY_MS } from '../tool-call';

// The real engine and state file, with a stub in place of the models.
let runner: ReflexionRunner;
let sessionSignal: AbortSignal | undefined;
jest.mock('../../lib/ai/reflexion/providers-env', () => ({
  runnerFromEnv: ({ signal }: { signal?: AbortSignal }) => {
    sessionSignal = signal;
    return runner;
  },
}));
jest.mock('../event-client', () => ({
  mcpEventClient: { send: jest.fn().mockResolvedValue({}) },
}));

const critique = (score: number): Critique => ({
  gstackDiagnosis: score,
  atomicBatches: score,
  productionEthos: score,
  modernWeb: score,
  score,
  passed: score >= 8,
  actionableFix: 'name the files',
});

/** A model call that takes `ms`, or stops when the session is cancelled. */
const takes = <T>(ms: number, value: T) =>
  jest.fn(
    () =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => resolve(value), ms);
        sessionSignal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(sessionSignal?.reason);
        });
      })
  );

const stubRunner = (over: Partial<ReflexionRunner> = {}): ReflexionRunner => ({
  generate: takes(1000, 'the plan'),
  critique: takes(1000, critique(9)),
  adjudicate: takes(1000, 'ship it'),
  interview: takes(1000, {
    runId: 'x',
    revision: 0,
    recommendation: 'approve' as const,
    questions: [],
  }),
  getUsage: () => ({ tokens: 0, costUsd: 0 }),
  models: { creator: 'a', critic: 'b', adjudicator: 'b' },
  wasDegraded: () => false,
  ...over,
});

const text = (r: { content: { text: string }[] }) => r.content[0].text;
const answers = { decisions: [{ id: 'q1', answer: 'use Postgres' }] };

let stateDir: string;
let handlers: ReflexionHandlers;
const stateFile = () => readFile(path.join(stateDir, 'state.json'), 'utf8');
const saved = async () => JSON.parse(await stateFile());

/** A run that waits for one answer about its plan. */
const park = () =>
  new FileStateStore(stateDir).save({
    version: 2,
    runId: 'run-1',
    brief: 'the brief',
    phase: 'AWAITING_ANSWERS',
    plan: '## Data\nold\n\n## Rest\nkept',
    critiques: [critique(7)],
    revision: 0,
    params: { passThreshold: 8, maxRevisions: 0, maxStructuralRepairs: 1 },
    usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
    interview: {
      runId: 'run-1',
      revision: 0,
      recommendation: 'refine-plan',
      questions: [
        {
          id: 'q1',
          target: 'plan',
          ref: '## Data',
          question: 'Which database?',
          why: 'cost',
        },
      ],
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

const resume = (call = {}) =>
  handlers.handleReflexionResume({ runId: 'run-1', stateDir, answers }, call);
const status = () =>
  handlers.handleReflexionStatus({ runId: 'run-1', stateDir });

beforeEach(async () => {
  stateDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'tls-run-')));
  handlers = new ReflexionHandlers();
  runner = stubRunner({
    generate: takes(1000, '## Data\nPostgres\n\n## Rest\nkept'),
  });
  await park();
  // The engine reads and writes the state file with synchronous calls.
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await rm(stateDir, { recursive: true, force: true });
});

describe('reflexion_resume when the call is cancelled', () => {
  it.each([
    ['the refinement', 500, 'REFINING_PLAN'],
    ['the critique', 1500, 'CRITIQUING'],
    ['the verdict', 2500, 'ADJUDICATING'],
    ['the interview', 3500, 'INTERVIEWING'],
  ])('stops during %s, and can be resumed', async (_, after, phase) => {
    const stop = new AbortController();
    const cancelled = resume({ signal: stop.signal });
    await jest.advanceTimersByTimeAsync(after);
    stop.abort();
    await cancelled;

    const calls = () =>
      [runner.generate, runner.critique, runner.adjudicate, runner.interview]
        .map((call) => (call as jest.Mock).mock.calls.length)
        .reduce((a, b) => a + b, 0);
    const before = calls();
    const stopped = await stateFile();
    expect(JSON.parse(stopped).phase).toBe(phase);
    expect(JSON.parse(stopped).stopReason).toBeUndefined();
    await jest.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    expect(calls()).toBe(before);
    expect(await stateFile()).toBe(stopped);

    const again = resume();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(text(await again)).toContain('Verdict: ship it');
    expect((await saved()).phase).toBe('APPROVED');
    expect((await saved()).plan).toContain('Postgres');
  });
});

describe('reflexion_resume with a progress token', () => {
  it('sends progress at each step and during a long model call, and waits', async () => {
    runner.critique = takes(200_000, critique(9));
    const progress = jest.fn();
    const call = resume({ progress });
    await jest.advanceTimersByTimeAsync(1500);
    expect(progress).toHaveBeenCalledWith('resume');
    expect(progress).toHaveBeenLastCalledWith('critique, revision 1');

    progress.mockClear();
    await jest.advanceTimersByTimeAsync(PROGRESS_EVERY_MS * 4);
    expect(progress).toHaveBeenCalledTimes(4);
    expect(progress).toHaveBeenLastCalledWith(
      'still running: critique, revision 1'
    );

    await jest.advanceTimersByTimeAsync(200_000);
    expect(text(await call)).toContain('Verdict: ship it');
    progress.mockClear();
    await jest.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    expect(progress).not.toHaveBeenCalled();
  });
});

describe('reflexion_resume without a progress token', () => {
  const slow = async () => {
    runner.critique = takes(200_000, critique(9));
    const call = resume();
    await jest.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    return call;
  };

  it('answers in time, goes on, and gives the final plan in reflexion_status', async () => {
    const answer = await slow();
    expect(answer.isError).toBeFalsy();
    expect(text(answer)).toContain('Run ID: run-1');
    expect(text(answer)).toContain('still running');
    expect(text(answer)).toContain(
      `reflexion_status with ${JSON.stringify({ runId: 'run-1', stateDir })}`
    );

    await jest.advanceTimersByTimeAsync(200_000);
    const before = await stateFile();
    const finished = text(await status());
    expect(finished).toContain('Phase: APPROVED');
    expect(finished).toContain('## Data\nPostgres');
    expect(finished).not.toContain('approve"');
    expect(await stateFile()).toBe(before);
    expect((await saved()).stopReason).toBe('passed');
  });

  it('gives the plan and says it is not approved when the revisions ran out', async () => {
    runner.critique = takes(1000, critique(5));
    const call = resume();
    await jest.advanceTimersByTimeAsync(20_000);

    const said = text(await call);
    expect(said).toContain('Run stopped without passing (max-revisions).');
    expect(said).toContain('is not approved');
    expect(said).toContain('Plan:\n## Data\nPostgres');
    expect(said).not.toContain('IDE Prompt');
    expect((await saved()).phase).toBe('STOPPED(max-revisions)');
  });

  it('refuses a second resume of the run until the first has ended', async () => {
    await slow();
    const second = await resume();
    expect(second).toMatchObject({ isError: true });
    expect(text(second)).toContain('Run run-1 is still running');
    expect(runner.generate).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(200_000);
    const third = resume();
    await jest.advanceTimersByTimeAsync(250_000);
    expect(text(await third)).not.toContain('is still running');
  });

  it('saves a later failure as STOPPED(error), which can be read and resumed', async () => {
    runner.critique = jest.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150_000));
      throw new Error('the model is down');
    });
    const call = resume();
    await jest.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    await call;
    await jest.advanceTimersByTimeAsync(100_000);
    expect((await saved()).phase).toBe('STOPPED(error)');
    const failed = await status();
    expect(failed.isError).toBeFalsy();
    expect(text(failed)).toContain('Phase: STOPPED(error)');

    runner.critique = takes(1000, critique(9));
    const again = resume();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(text(await again)).toContain('Verdict: ship it');
  });

  it('stops in the background when the server stops, without a failed state', async () => {
    runner.critique = takes(200_000, critique(9));
    const stopping = new AbortController();
    const call = resume({ stopping: stopping.signal });
    await jest.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    await call;
    stopping.abort();
    await jest.advanceTimersByTimeAsync(300_000);
    expect(runner.adjudicate).not.toHaveBeenCalled();
    expect((await saved()).phase).toBe('CRITIQUING');
  });

  it('returns a failure within the time limit as an error', async () => {
    runner.critique = jest.fn().mockRejectedValue(new Error('no key'));
    const call = resume();
    await jest.advanceTimersByTimeAsync(5000);
    expect(await call).toMatchObject({ isError: true });
    expect((await saved()).phase).toBe('CRITIQUING');
  });
});

describe('reflexion_status for a finished run', () => {
  const finish = async (over: object) => {
    const state = await saved();
    await new FileStateStore(stateDir).save({ ...state, ...over });
  };

  it('gives the plan of a run that stopped without passing, and changes nothing', async () => {
    await finish({
      phase: 'STOPPED(max-revisions)',
      stopReason: 'max-revisions',
    });
    const before = await stateFile();
    const answer = text(await status());
    expect(answer).toContain('stopped without passing (max-revisions)');
    expect(answer).toContain('## Data\nold');
    expect(await stateFile()).toBe(before);
  });

  it('says so when the run ended before it had a plan', async () => {
    await finish({ phase: 'STOPPED(error)', stopReason: 'error', plan: '' });
    expect(text(await status())).toContain('It has no plan.');
  });
});

describe('reflexion_loop', () => {
  const start = async (call = {}) => {
    // The tool takes no stateDir: it writes in the folder the server runs in.
    const before = process.cwd();
    process.chdir(stateDir);
    // The stub's plan fails the structure check once; the critic then grades it.
    const answer = text(
      await handlers.handleReflexionLoop({ brief: 'b', maxRevisions: 1 }, call)
    );
    process.chdir(before);
    stateDir = path.join(stateDir, '.reflexion-out');
    return /Run ID: (\S+)/.exec(answer)?.[1];
  };
  afterEach(() => {
    stateDir = path.dirname(stateDir);
  });

  it('goes on in the background when its call is cancelled', async () => {
    const stop = new AbortController();
    await start({ signal: stop.signal });
    stop.abort();
    await jest.advanceTimersByTimeAsync(10_000);
    expect((await saved()).phase).toBe('APPROVED');
  });

  it('stops with the server, and refuses a resume while it runs', async () => {
    const stopping = new AbortController();
    const runId = await start({ stopping: stopping.signal });
    await jest.advanceTimersByTimeAsync(500);
    const second = await handlers.handleReflexionResume({
      runId,
      stateDir,
      answers: { directive: 'approve' },
    });
    expect(text(second)).toContain('is still running');

    stopping.abort();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(runner.critique).not.toHaveBeenCalled();
    expect((await saved()).phase).toBe('GENERATING');
  });
});
