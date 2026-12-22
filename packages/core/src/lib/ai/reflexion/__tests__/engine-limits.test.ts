import {
  ReflexionConfig,
  ReflexionRunner,
  resumeReflexion,
  runReflexion,
} from '../engine';
import {
  Answers,
  LoopParamsSchema,
  ReflexionStateV2,
  UsageSnapshotSchema,
} from '../schema';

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

/**
 * A runner whose every model call costs `price` ($1 unless given) and 1000
 * tokens. The cost is added up call by call, as a real runner does.
 */
function meteredRunner(spent = 0, price = 1) {
  let cost = 0;
  for (let i = 0; i < spent; i++) cost += price;
  const usage = () => ({ tokens: spent * 1000, costUsd: cost });
  const call = <T>(reply: T) =>
    jest.fn(async () => {
      spent += 1;
      cost += price;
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

  // [what, saved with the run, passed by the caller, answers, spent before,
  //  calls made, limits saved at the end]. Every call costs $1, 1000 tokens.
  const two = ['generate', 'critique'];
  it.each([
    [
      'a saved limit holds when the caller passes none',
      { maxCostUsd: 0.5, maxTotalTokens: 500 },
      undefined,
      {},
      1,
      [],
      { maxCostUsd: 0.5, maxTotalTokens: 500 },
    ],
    [
      'a limit the caller passes replaces the saved one: lower',
      { maxCostUsd: 5 },
      { maxCostUsd: 0.5 },
      {},
      1,
      [],
      { maxCostUsd: 0.5 },
    ],
    [
      'a limit the caller passes replaces the saved one: higher',
      { maxCostUsd: 0.5 },
      { maxCostUsd: 50 },
      {},
      1,
      [...CALLS],
      { maxCostUsd: 50 },
    ],
    [
      'the caller replaces one kind only; the other stays as saved',
      { maxCostUsd: 50, maxTotalTokens: 1500 },
      { maxCostUsd: 60 },
      {},
      0,
      two,
      { maxCostUsd: 60, maxTotalTokens: 1500 },
    ],
    [
      'a token answer leaves the cost limit of the caller alone',
      {},
      { maxCostUsd: 1.5 },
      { tokens: '100000' },
      0,
      two,
      { maxCostUsd: 1.5, maxTotalTokens: 100000 },
    ],
    [
      'a token answer does not bring back a saved cost limit the caller replaced',
      { maxCostUsd: 10 },
      { maxCostUsd: 1.5 },
      { tokens: '100000' },
      0,
      two,
      { maxCostUsd: 1.5, maxTotalTokens: 100000 },
    ],
    [
      'a cost answer leaves the token limit of the caller alone',
      {},
      { maxTotalTokens: 1500 },
      { cost: '100' },
      0,
      two,
      { maxCostUsd: 100, maxTotalTokens: 1500 },
    ],
    [
      'an answer cannot go above the limit the caller passed',
      {},
      { maxCostUsd: 1.5, maxTotalTokens: 9000 },
      { cost: '100', tokens: '99999' },
      0,
      two,
      { maxCostUsd: 1.5, maxTotalTokens: 9000 },
    ],
    [
      'an answer replaces a saved limit when the caller passes none',
      { maxCostUsd: 0.5 },
      undefined,
      { cost: '50' },
      1,
      [...CALLS],
      { maxCostUsd: 50 },
    ],
  ])('%s', async (_, saved, budget, given, spent, calls, kept) => {
    const { runner, called } = meteredRunner(spent);
    const { stateStore, lastParams } = store();
    const cfg = { brief: 'b', mode: 'interview' as const, stateStore, budget };

    await resumeReflexion(
      runner,
      parked(saved),
      answers({ ...given, plan: 'change it' }),
      cfg
    );

    expect(called()).toEqual(calls);
    expect(lastParams()).toMatchObject(kept);
  });
});

describe('a limit set when the run starts', () => {
  it.each([{ maxCostUsd: 0 }, { maxCostUsd: -1 }, { maxTotalTokens: 0 }])(
    'cannot be saved as %j: a saved limit is above 0',
    (params) => {
      expect(LoopParamsSchema.safeParse(params).success).toBe(false);
      expect(LoopParamsSchema.safeParse({}).success).toBe(true);
    }
  );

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

describe('spending is counted across all sessions of a run', () => {
  // Session 1 spent $2.50 and 2500 tokens. In this session every call costs
  // $1 and 1000 tokens, so the first call passes a limit of $3 or 3000 tokens.
  const before = { totalTokens: 2500, costUsd: 2.5 };
  const session2 = (
    budget: ReflexionConfig['budget'],
    saved: Partial<ReflexionStateV2['params']>,
    usage: object = { allSessions: before }
  ) => {
    const { runner, called } = meteredRunner();
    const { stateStore } = store();
    const state = parked(saved);
    Object.assign(state.usage, usage);
    const cfg = { brief: 'b', mode: 'interview' as const, stateStore, budget };
    const run = resumeReflexion(runner, state, answers({ plan: 'x' }), cfg);
    const usageSaved = () => stateStore.save.mock.calls.at(-1)?.[0].usage;
    return { run, called, usageSaved };
  };

  it.each([
    ['the command resumes with $3', { maxCostUsd: 3 }, { maxCostUsd: 3 }],
    [
      'reflexion_resume resumes a run saved with $3',
      undefined,
      { maxCostUsd: 3 },
    ],
    ['the command resumes with 3000 tokens', { maxTotalTokens: 3000 }, {}],
    [
      'reflexion_resume resumes a run saved with 3000 tokens',
      undefined,
      { maxTotalTokens: 3000 },
    ],
  ])('stops after one more call when %s', async (_, budget, saved) => {
    const { run, called, usageSaved } = session2(budget, saved);

    expect((await run).stopReason).toBe('budget-exceeded');
    expect(called()).toEqual(['generate']);
    expect(usageSaved().allSessions).toEqual({
      totalTokens: 3500,
      costUsd: 3.5,
    });
  });

  // Four calls of $1 after the $2.50 of session 1, under a limit of $10.
  it.each([
    ['stops at the limit', 3, 3500],
    ['ends without reaching it', 10, 6500],
  ])(
    'gives the whole run spending in a result that %s',
    async (_, maxCostUsd, tokens) => {
      const { run } = session2(undefined, { maxCostUsd });

      const res = await run;

      expect(res.usage?.allSessions).toEqual({
        totalTokens: tokens,
        costUsd: tokens / 1000,
      });
    }
  );

  it('gives no whole run spending for a run with no cost or token limit', async () => {
    const { run } = session2({ maxWallClockMs: 60000 }, {}, {});

    expect((await run).usage).not.toHaveProperty('allSessions');
  });

  // A limit is a limit: no call starts once spending has reached it.
  it.each([
    ['$2 of $3 are spent: one more call', { costUsd: 2 }, 3, ['generate']],
    [
      'nothing is spent and one call costs the whole limit',
      {},
      1,
      ['generate'],
    ],
    ['the limit is reached already: no call', { costUsd: 3 }, 3, []],
  ])('stops at the limit when %s', async (_, spent, maxCostUsd, calls) => {
    const before = { allSessions: { totalTokens: 0, costUsd: 0, ...spent } };
    const { run, called } = session2(undefined, { maxCostUsd }, before);

    expect((await run).stopReason).toBe('budget-exceeded');
    expect(called()).toEqual(calls);
  });

  // Earlier sessions reached the limit: this session makes no call, and the
  // result says what the run spent of which limit, on either way through.
  it.each([
    [
      'a cost',
      'a plan answer',
      { costUsd: 4 },
      { maxCostUsd: 3 },
      { plan: 'x' },
    ],
    [
      'a cost',
      'a loop answer',
      { costUsd: 4 },
      { maxCostUsd: 3 },
      { tokens: '9' },
    ],
    [
      'a token',
      'a plan answer',
      { totalTokens: 5000 },
      { maxTotalTokens: 3000 },
      { plan: 'x' },
    ],
  ])(
    'says %s limit was reached before this session, after %s',
    async (_, _how, spent, saved, given) => {
      const { runner, called } = meteredRunner();
      const state = parked(saved);
      state.usage.allSessions = { totalTokens: 0, costUsd: 0, ...spent };
      const cfg = { brief: 'b', mode: 'interview' as const };

      const res = await resumeReflexion(runner, state, answers(given), cfg);

      expect(called()).toEqual([]);
      expect(res.stopReason).toBe('budget-exceeded');
      expect(res.limitReachedBefore).toEqual(
        'costUsd' in spent
          ? { kind: 'cost', spent: 4, limit: 3 }
          : { kind: 'tokens', spent: 5000, limit: 3000 }
      );
    }
  );

  // The answer's own limit: a higher one passed now cannot help, so the result
  // names the answer. Capped by a lower limit passed now, it is not the answer's.
  it.each([
    ['names the answer as the source', undefined, { fromAnswer: true }],
    ['does not when a lower passed limit holds', 0.5, {}],
  ])('when an answer set the limit, it %s', async (_, maxCostUsd, extra) => {
    const { runner } = meteredRunner();
    const state = parked({ maxCostUsd: 3 });
    state.usage.allSessions = { totalTokens: 0, costUsd: 2 };
    const cfg: ReflexionConfig = { brief: 'b', budget: { maxCostUsd } };

    const res = await resumeReflexion(runner, state, answers({ cost: '1' }), {
      ...cfg,
      mode: 'interview',
    });

    expect(res.limitReachedBefore).toEqual({
      kind: 'cost',
      spent: 2,
      limit: maxCostUsd ?? 1,
      ...extra,
    });
  });

  it('does not say so when this session spent up to the limit', async () => {
    const { run, called } = session2(undefined, { maxCostUsd: 3 });

    const res = await run;

    expect(called()).toEqual(['generate']);
    expect(res.limitReachedBefore).toBeUndefined();
  });

  // Ten calls of $0.10 add up to 0.9999999999999999 in floating point. The
  // tenth call still reaches a $1 limit: no eleventh call starts.
  it.each([
    ['in one session', 9, 0],
    ['across sessions', 0, 9],
  ])('stops after the tenth $0.10 call %s', async (_, now, earlier) => {
    const { runner, called } = meteredRunner(now, 0.1);
    let costUsd = 0;
    for (let i = 0; i < earlier; i++) costUsd += 0.1;
    const state = parked({ maxCostUsd: 1 });
    state.usage.allSessions = { totalTokens: 0, costUsd };
    const cfg = { brief: 'b', mode: 'interview' as const };

    const res = await resumeReflexion(
      runner,
      state,
      answers({ plan: 'x' }),
      cfg
    );

    expect(res.stopReason).toBe('budget-exceeded');
    expect(called()).toEqual(['generate']);
  });

  // Below half a millionth of a dollar the limit rounds to 0 millionths; a run
  // that has spent nothing still makes its first call.
  it('makes the first call under a limit too small to count in millionths', async () => {
    const { runner, called } = meteredRunner(0, 0.000001);
    const cfg = { brief: 'b', mode: 'interview' as const };

    const res = await resumeReflexion(
      runner,
      parked({ maxCostUsd: 0.0000004 }),
      answers({ plan: 'x' }),
      cfg
    );

    expect(res.limitReachedBefore).toBeUndefined();
    expect(called()).toEqual(['generate']);
  });

  it('refuses a saved spending below 0, which would raise the limit', () => {
    const allSessions = { totalTokens: 0, costUsd: -100 };
    const usage = { ...parked().usage, allSessions };

    expect(UsageSnapshotSchema.safeParse(usage).success).toBe(false);
  });

  it('starts from 0 for a state saved before spending was recorded', async () => {
    const old = { totalTokens: 2500, costUsd: 2.5 };
    const { run, called, usageSaved } = session2(
      undefined,
      { maxCostUsd: 3 },
      old
    );

    await run;

    expect(called()).toEqual(['generate', 'critique', 'adjudicate']);
    expect(usageSaved().allSessions).toEqual({ totalTokens: 3000, costUsd: 3 });
  });

  it('saves nothing new for a run with no cost or token limit', async () => {
    const { run, usageSaved } = session2({ maxWallClockMs: 60000 }, {}, {});

    await run;

    expect(Object.keys(usageSaved())).toEqual([
      'totalTokens',
      'costUsd',
      'cachedReadTokens',
      'cacheWriteTokens',
      'estimatedCacheSavingsUsd',
      'perPhase',
    ]);
  });
});
