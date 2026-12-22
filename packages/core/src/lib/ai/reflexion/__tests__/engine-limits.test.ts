import {
  ReflexionConfig,
  ReflexionRunner,
  resumeReflexion,
  runReflexion,
} from '../engine';
import { Answers, ReflexionStateV2 } from '../schema';

const critique = {
  passed: true,
  score: 9,
  actionableFix: '',
  gstackDiagnosis: 9,
  atomicBatches: 9,
  productionEthos: 9,
  modernWeb: 9,
};
const CALLS = ['generate', 'critique', 'adjudicate', 'interview'] as const;

/** A runner whose every model call costs $1 and 1000 tokens. */
function meteredRunner(spent = 0) {
  const usage = () => ({ tokens: spent * 1000, costUsd: spent });
  const call = <T>(reply: T) =>
    jest.fn(async () => {
      spent += 1;
      return reply;
    });
  const runner = {
    generate: call('## Section A\nnew'),
    critique: call(critique),
    adjudicate: call('verdict'),
    interview: call({
      runId: 'r',
      revision: 1,
      recommendation: 'approve' as const,
      questions: [],
    }),
    getUsage: jest.fn(usage),
    wasDegraded: () => false,
    models: { creator: 'gemini', critic: 'claude', adjudicator: 'claude' },
  };
  const called = () => CALLS.filter((c) => runner[c].mock.calls.length > 0);
  return { runner: runner as unknown as ReflexionRunner, called };
}

/** A parked run with one question per setting and one about the plan. */
function parked(params: Partial<ReflexionStateV2['params']> = {}) {
  const ask = (id: string, target: 'loop' | 'plan', ref: string) => ({
    id,
    target,
    ref,
    question: '?',
    why: '!',
  });
  return {
    version: 2,
    runId: 'r',
    brief: 'b',
    phase: 'AWAITING_ANSWERS',
    plan: '## Section A\nold',
    critiques: [critique],
    revision: 0,
    params: {
      passThreshold: 8,
      maxRevisions: 3,
      maxStructuralRepairs: 1,
      ...params,
    },
    usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
    createdAt: 'd',
    updatedAt: 'd',
    interview: {
      runId: 'r',
      revision: 0,
      recommendation: 'tune-loop',
      questions: [
        ask('cost', 'loop', 'maxCostUsd'),
        ask('tokens', 'loop', 'maxTotalTokens'),
        ask('plan', 'plan', '## Section A'),
      ],
    },
  } as ReflexionStateV2;
}

const answers = (pairs: Record<string, string>): Answers => ({
  runId: 'r',
  decisions: Object.entries(pairs).map(([id, answer]) => ({ id, answer })),
});

function store() {
  const save = jest.fn().mockResolvedValue(undefined);
  const lastParams = () => save.mock.calls.at(-1)?.[0].params;
  return { stateStore: { save, load: jest.fn() }, lastParams };
}

describe('a limit set in a resume answer', () => {
  // The answers refine the plan, so the session calls, in order: generate,
  // critique, adjudicate, interview. Each costs $1 and 1000 tokens.
  it.each([
    ['generate', { cost: '0.5' }, 1, []],
    ['critique', { cost: '0.5' }, 0, ['generate']],
    ['adjudicate', { cost: '1.5' }, 0, ['generate', 'critique']],
    ['interview', { cost: '2.5' }, 0, ['generate', 'critique', 'adjudicate']],
    ['critique', { tokens: '500' }, 0, ['generate']],
    [
      'interview',
      { tokens: '2500' },
      0,
      ['generate', 'critique', 'adjudicate'],
    ],
  ])(
    'stops before the %s call once %j is passed',
    async (_, limit, spentBefore, expected) => {
      const { runner, called } = meteredRunner(spentBefore);
      const cfg: ReflexionConfig = { brief: 'b', mode: 'interview' };

      const res = await resumeReflexion(
        runner,
        parked(),
        answers({ ...limit, plan: 'change it' }),
        cfg
      );

      expect(called()).toEqual(expected);
      expect(res.stopReason).toBe('budget-exceeded');
    }
  );

  it('is saved with the run, and keeps the other limits of the session', async () => {
    const { runner } = meteredRunner();
    const { stateStore, lastParams } = store();
    const cfg: ReflexionConfig = {
      brief: 'b',
      mode: 'interview',
      stateStore,
      budget: { maxWallClockMs: 60000 },
    };

    await resumeReflexion(runner, parked(), answers({ cost: '9' }), cfg);

    expect(lastParams()).toMatchObject({ maxCostUsd: 9 });
    expect(cfg.budget).toMatchObject({
      maxCostUsd: 9,
      maxWallClockMs: 60000,
    });
  });

  it.each([
    ['the caller gives none', undefined],
    ['the caller gives a higher one', { maxCostUsd: 3, maxTotalTokens: 9000 }],
  ])('holds in a later session when %s', async (_, budget) => {
    const { runner, called } = meteredRunner(1);
    const state = parked({ maxCostUsd: 0.5, maxTotalTokens: 500 });
    const cfg: ReflexionConfig = { brief: 'b', mode: 'interview', budget };

    const res = await resumeReflexion(
      runner,
      state,
      answers({ plan: 'change it' }),
      cfg
    );

    expect(called()).toEqual([]);
    expect(res.stopReason).toBe('budget-exceeded');
  });

  it('gives way to a lower limit of the caller, and to a later answer', async () => {
    const lower = meteredRunner(1);
    const state = parked({ maxCostUsd: 5 });
    const tight: ReflexionConfig = { brief: 'b', budget: { maxCostUsd: 0.5 } };
    await resumeReflexion(lower.runner, state, answers({ plan: 'x' }), tight);
    expect(lower.called()).toEqual([]);

    const raised = meteredRunner(1);
    const { stateStore, lastParams } = store();
    const res = await resumeReflexion(
      raised.runner,
      parked({ maxCostUsd: 0.5 }),
      answers({ cost: '50' }),
      { brief: 'b', mode: 'interview', stateStore }
    );
    expect(res.stopReason).toBe('passed');
    expect(lastParams()).toMatchObject({ maxCostUsd: 50 });
  });
});

describe('a limit set when the run starts', () => {
  it('is saved with the run, so a resume that passes none still has it', async () => {
    const { runner } = meteredRunner();
    const { stateStore, lastParams } = store();

    await runReflexion(runner, {
      brief: 'b',
      mode: 'interview',
      stateStore,
      budget: { maxCostUsd: 20, maxTotalTokens: 90000 },
    });

    expect(lastParams()).toMatchObject({
      maxCostUsd: 20,
      maxTotalTokens: 90000,
    });
  });

  it('saves no limit when the run has none', async () => {
    const { runner } = meteredRunner();
    const { stateStore, lastParams } = store();

    await runReflexion(runner, { brief: 'b', mode: 'interview', stateStore });

    expect(lastParams()).toEqual({
      passThreshold: 8,
      maxRevisions: 3,
      maxStructuralRepairs: 1,
      focus: undefined,
    });
  });
});
