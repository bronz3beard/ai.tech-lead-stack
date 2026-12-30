import {
  ReflexionConfig,
  ReflexionRunner,
  resumeReflexion,
  runReflexion,
} from '../engine';
import { unknownCostNote } from '../pricing';
import {
  Answers,
  Critique,
  ReflexionStateV2,
  Interview,
  UsageSnapshotSchema,
} from '../schema';

function createMockRunner(
  generateResponse = 'plan',
  critiqueResponse = {
    passed: true,
    score: 9,
    actionableFix: '',
    gstackDiagnosis: 9,
    atomicBatches: 9,
    productionEthos: 9,
    modernWeb: 9,
  },
  adjudicateResponse = 'verdict',
  interviewResponse: Interview = {
    runId: '123',
    revision: 0,
    recommendation: 'approve',
    questions: [],
  },
  usageResponse = { tokens: 10, costUsd: 0.1 }
): ReflexionRunner {
  return {
    generate: jest.fn().mockResolvedValue(generateResponse),
    critique: jest.fn().mockResolvedValue(critiqueResponse),
    adjudicate: jest.fn().mockResolvedValue(adjudicateResponse),
    interview: jest.fn().mockResolvedValue(interviewResponse),
    getUsage: jest.fn().mockReturnValue(usageResponse),
    wasDegraded: jest.fn(() => false),
    models: { creator: 'gemini', critic: 'claude', adjudicator: 'claude' },
  };
}

describe('engine v2', () => {
  describe('a cost limit with a model that has no price', () => {
    const unpriced = () => ({
      ...createMockRunner(),
      unpricedRoleModels: () => ['mistral/x', 'groq/y'],
    });
    const refusal =
      'The cost limit cannot be kept: no price is known for mistral/x, groq/y. Remove the cost limit, or use models that have a price.';

    it('refuses to start, before any model is called', async () => {
      const runner = unpriced();
      const cfg: ReflexionConfig = { brief: 't', budget: { maxCostUsd: 1 } };

      await expect(runReflexion(runner, cfg)).rejects.toThrow(refusal);
      await expect(
        resumeReflexion(runner, {} as ReflexionStateV2, {} as Answers, cfg)
      ).rejects.toThrow(refusal);
      expect(runner.generate).not.toHaveBeenCalled();
    });

    it('names the unpriced models in the result and in the saved state', async () => {
      const usage = { tokens: 10, costUsd: 0, unpricedModels: ['mistral/x'] };
      const none = undefined;
      const runner = createMockRunner('plan', none, none, none, usage);
      const save = jest.fn();
      const stateStore = { save, load: jest.fn() };

      const res = await runReflexion(runner, { brief: 't', stateStore });

      expect(res.usage?.unpricedModels).toEqual(['mistral/x']);
      expect(save.mock.lastCall[0].usage.unpricedModels).toEqual(['mistral/x']);
      expect(unknownCostNote(res.usage)).toBe(
        'Cost unknown: no price is known for mistral/x. The recorded $0.0000 covers the other models only.'
      );
      expect(
        unknownCostNote({ costUsd: 1, unpricedModels: [] })
      ).toBeUndefined();
    });

    it('keeps the models an earlier session had no price for', async () => {
      const usage = { tokens: 10, costUsd: 0, unpricedModels: ['groq/y'] };
      const none = undefined;
      const runner = createMockRunner('plan', none, none, none, usage);
      const save = jest.fn();
      const earlier = {
        critiques: [],
        usage: { unpricedModels: ['mistral/x'] },
      } as unknown as ReflexionStateV2;

      await runReflexion(
        runner,
        { brief: 't', stateStore: { save, load: jest.fn() } },
        undefined,
        earlier
      );

      const saved = save.mock.lastCall[0].usage.unpricedModels;
      expect(saved).toEqual(['mistral/x', 'groq/y']);
    });

    it('carries the estimated models into the result and the saved state, across a resume', async () => {
      const rate = { inputUsdPerMTok: 1, outputUsdPerMTok: 5 };
      const model = (id: string, from: string) =>
        ({ id, basis: 'family', from, high: rate }) as const;
      const estimatedModels = [model('a', 'now'), model('b', 'now')];
      const usage = { tokens: 10, costUsd: 0, estimatedModels };
      const none = undefined;
      const runner = createMockRunner('plan', none, none, none, usage);
      const save = jest.fn();
      const earlier = {
        critiques: [],
        usage: {
          estimatedModels: [model('b', 'before'), model('c', 'before')],
        },
      } as unknown as ReflexionStateV2;

      const res = await runReflexion(
        runner,
        { brief: 't', stateStore: { save, load: jest.fn() } },
        undefined,
        earlier
      );

      expect(res.usage?.estimatedModels).toEqual(estimatedModels);
      const saved = UsageSnapshotSchema.parse(save.mock.lastCall[0].usage);
      // One entry per model; this session's entry replaces the earlier one.
      expect(saved.estimatedModels).toEqual([
        model('b', 'now'),
        model('c', 'before'),
        model('a', 'now'),
      ]);
      // A later session that called no estimated model keeps the list.
      const quiet = createMockRunner();
      const state = {
        critiques: [],
        usage: saved,
      } as unknown as ReflexionStateV2;
      await runReflexion(
        quiet,
        { brief: 't', stateStore: { save, load: jest.fn() } },
        undefined,
        state
      );
      expect(save.mock.lastCall[0].usage.estimatedModels).toHaveLength(3);
    });

    it('runs when there is no cost limit', async () => {
      const cfg: ReflexionConfig = { brief: 't', mode: 'auto' };

      expect((await runReflexion(unpriced(), cfg)).stopReason).toBe('passed');
    });
  });

  describe('moving the planner up after a stalled round', () => {
    const run = async (extra: Partial<ReflexionRunner>) => {
      const stalled = { passed: false, score: 3, actionableFix: 'x' };
      const runner: ReflexionRunner = {
        ...createMockRunner('plan', stalled as Critique),
        models: { creator: 'claude-haiku-4-5', critic: 'c', adjudicator: 'c' },
        escalatePlanner: jest.fn(),
        ...extra,
      };
      const events: string[] = [];
      const cfg = { brief: 't', autoEscalate: true, maxRevisions: 3 };
      await runReflexion(runner, { ...cfg, mode: 'auto' }, (e) => {
        if (e.phase === 'escalate') events.push(`${e.from} -> ${e.to}`);
      });
      return { events, moved: runner.escalatePlanner };
    };

    it('a runner that names no target sends the event as before', async () => {
      const { events, moved } = await run({});

      expect(events).toEqual(['claude-haiku-4-5 -> claude-sonnet-4-6']);
      expect(moved).toHaveBeenCalledWith('claude-sonnet-4-6');
    });

    it('sends no event when the runner says the planner stays', async () => {
      const { events, moved } = await run({
        escalationTarget: () => undefined,
      });

      expect(events).toEqual([]);
      expect(moved).not.toHaveBeenCalled();
    });

    it('names the model the planner really moves to', async () => {
      const escalationTarget = () => 'claude-opus-4-6';
      const { events, moved } = await run({ escalationTarget });

      expect(events).toEqual(['claude-haiku-4-5 -> claude-opus-4-6']);
      expect(moved).toHaveBeenCalledWith('claude-opus-4-6');
    });
  });

  it('legacy auto mode works like v1', async () => {
    const runner = createMockRunner();
    const cfg: ReflexionConfig = { brief: 'test', mode: 'auto' };
    const res = await runReflexion(runner, cfg);
    expect(res.finalPassed).toBe(true);
    expect(res.stopReason).toBe('passed');
  });

  it.each([
    { said: 'no with 8.5', score: 8.5, passes: true, stop: 'passed' },
    { said: 'no with 7', score: 7, passes: false, stop: 'max-revisions' },
  ])(
    "$said: the report and the adjudicator get the loop's own answer",
    async (row) => {
      const { score, passes, stop } = row;
      const critique = { passed: false, score, actionableFix: 'x' } as Critique;
      const runner = createMockRunner('plan', critique as never);
      const limits = { maxRevisions: 0, maxStructuralRepairs: 0 };
      const cfg = { brief: 't', mode: 'auto', ...limits } as const;
      const res = await runReflexion(runner, cfg);
      expect(res.stopReason).toBe(stop);
      expect(res.finalPassed).toBe(passes);
      expect(jest.mocked(runner.adjudicate).mock.calls[0][0]).toContain(
        `| PASSED: ${passes}\n`
      );
    }
  );

  describe('a plan accepted with "no" and 8.5, in a later session', () => {
    const state = (over: Partial<ReflexionStateV2> = {}) =>
      ({
        version: 2,
        runId: '1',
        brief: 't',
        phase: 'AWAITING_ANSWERS',
        plan: 'p',
        critiques: [{ passed: false, score: 8.5, actionableFix: 'x' }],
        revision: 0,
        params: { passThreshold: 8, maxRevisions: 0, maxStructuralRepairs: 0 },
        usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
        ...over,
      }) as ReflexionStateV2;

    it.each([
      { passThreshold: 8, passes: true },
      { passThreshold: 9, passes: false },
    ])('approved by the user at $passThreshold: $passes', async (row) => {
      const { passes, passThreshold } = row;
      const params = { ...state().params, passThreshold };
      const answers = { runId: '1', decisions: [], directive: 'approve' };
      const res = await resumeReflexion(
        createMockRunner(),
        state({ params }),
        answers as Answers,
        { brief: 't' }
      );
      expect(res.finalPassed).toBe(passes);
    });

    it('is still reported as passed when a limit stops the session', async () => {
      const res = await runReflexion(
        createMockRunner(),
        { brief: 't', mode: 'auto', budget: { maxTotalTokens: 1 } },
        undefined,
        state({ phase: 'ADJUDICATING' })
      );
      expect(res.stopReason).toBe('budget-exceeded');
      expect(res.finalPassed).toBe(true);
    });
  });

  it('interview mode full pass', async () => {
    const runner = createMockRunner();
    const cfg: ReflexionConfig = { brief: 'test', mode: 'interview' };
    const res = await runReflexion(runner, cfg);
    expect(res.finalPassed).toBe(true);
    expect(res.stopReason).toBe('passed');
  });

  it('budget gate trips', async () => {
    const runner = createMockRunner('plan', undefined, undefined, undefined, {
      tokens: 1000,
      costUsd: 10,
    });
    const cfg: ReflexionConfig = {
      brief: 'test',
      mode: 'auto',
      budget: { maxCostUsd: 1 },
    };
    const res = await runReflexion(runner, cfg);
    expect(res.stopReason).toBe('budget-exceeded');
    expect(runner.generate).not.toHaveBeenCalled();
  });

  it('budget gate does not trip if cost is below maxCostUsd', async () => {
    const runner = createMockRunner('plan', undefined, undefined, undefined, {
      tokens: 100,
      costUsd: 0.5,
    });
    const cfg: ReflexionConfig = {
      brief: 'test',
      mode: 'auto',
      budget: { maxCostUsd: 1 },
    };
    const res = await runReflexion(runner, cfg);
    expect(res.stopReason).not.toBe('budget-exceeded');
    expect(runner.generate).toHaveBeenCalled();
  });

  it.each([
    ['below the threshold', 5, 'max-revisions', 'STOPPED(max-revisions)'],
    ['at the threshold', 8, 'passed', 'APPROVED'],
  ])(
    'an interview with no question ends a plan %s as %s: %s',
    async (_, score, stopReason, phase) => {
      const runner = createMockRunner('plan', {
        passed: false,
        score,
        actionableFix: 'fix',
        gstackDiagnosis: score,
        atomicBatches: score,
        productionEthos: score,
        modernWeb: score,
      });
      const save = jest.fn();
      const res = await runReflexion(runner, {
        brief: 'test',
        mode: 'interview',
        passThreshold: 8,
        // The plan fails the structure check once; the critic then grades it.
        maxRevisions: 1,
        stateStore: { save, load: jest.fn() },
      });
      expect(res.stopReason).toBe(stopReason);
      expect(save.mock.lastCall[0]).toMatchObject({ stopReason, phase });
    }
  );

  it('zero-question auto-approve', async () => {
    const runner = createMockRunner(
      'plan',
      {
        passed: false,
        score: 8,
        actionableFix: 'fix',
        gstackDiagnosis: 9,
        atomicBatches: 9,
        productionEthos: 9,
        modernWeb: 9,
      },
      'verdict',
      {
        runId: '1',
        revision: 0,
        recommendation: 'refine-plan',
        questions: [
          { id: '1', target: 'plan', ref: '## P0', question: 'q', why: 'w' },
        ],
      }
    );
    const cfg: ReflexionConfig = {
      brief: 'test',
      mode: 'interview',
      passThreshold: 8,
    };
    const res = await runReflexion(runner, cfg);
    expect(res.interview?.recommendation).toBe('approve');
    expect(res.interview?.questions).toHaveLength(0);
    expect(res.stopReason).toBe('passed');
  });

  it('resume refine-plan updates params', async () => {
    const runner = createMockRunner(
      'plan',
      {
        passed: true,
        score: 9,
        actionableFix: '',
        gstackDiagnosis: 9,
        atomicBatches: 9,
        productionEthos: 9,
        modernWeb: 9,
      },
      'verdict',
      { runId: '123', revision: 1, recommendation: 'approve', questions: [] }
    );
    const state: ReflexionStateV2 = {
      version: 2,
      runId: '123',
      brief: 'b',
      phase: 'AWAITING_ANSWERS',
      plan: 'old plan',
      critiques: [
        {
          passed: true,
          score: 9,
          actionableFix: '',
          gstackDiagnosis: 9,
          atomicBatches: 9,
          productionEthos: 9,
          modernWeb: 9,
        },
      ],
      revision: 1,
      params: { passThreshold: 8, maxRevisions: 3, maxStructuralRepairs: 1 },
      usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
      createdAt: 'd',
      updatedAt: 'd',
      interview: {
        runId: '123',
        revision: 0,
        recommendation: 'tune-loop',
        questions: [
          {
            id: 'q1',
            target: 'loop',
            ref: 'passThreshold',
            question: '?',
            why: '!',
          },
        ],
      },
    };
    const answers: Answers = {
      runId: '123',
      decisions: [{ id: 'q1', answer: '9' }],
    };
    const cfg: ReflexionConfig = { brief: 'b', mode: 'auto' };
    const res = await resumeReflexion(runner, state, answers, cfg);
    expect(state.params.passThreshold).toBe(9);
    expect(res.finalPassed).toBe(true);
  });

  it('resume refine-plan violation', async () => {
    const runner = createMockRunner('DUMMY_VIOLATION'); // Returns violation string
    const state: ReflexionStateV2 = {
      version: 2,
      runId: '123',
      brief: 'b',
      phase: 'AWAITING_ANSWERS',
      plan: 'old plan',
      critiques: [],
      revision: 0,
      params: { passThreshold: 8, maxRevisions: 3, maxStructuralRepairs: 1 },
      usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
      createdAt: 'd',
      updatedAt: 'd',
      interview: {
        runId: '123',
        revision: 0,
        recommendation: 'refine-plan',
        questions: [
          { id: 'q1', target: 'plan', ref: '## P0', question: '?', why: '!' },
        ],
      },
    };
    const answers: Answers = {
      runId: '123',
      decisions: [{ id: 'q1', answer: 'change this' }],
    };
    const cfg: ReflexionConfig = { brief: 'b' };
    const res = await resumeReflexion(runner, state, answers, cfg);
    expect(res.stopReason).toBe('refine-contract-violation');
  });

  it('gives a parked interview the real run id, not the one the model returned', async () => {
    const runner = createMockRunner(
      'plan',
      {
        passed: false,
        score: 5,
        actionableFix: 'fix',
        gstackDiagnosis: 5,
        atomicBatches: 5,
        productionEthos: 5,
        modernWeb: 5,
      },
      'verdict',
      {
        runId: 'made-up-by-the-model',
        revision: 0,
        recommendation: 'refine-plan',
        questions: [
          { id: 'q1', target: 'plan', ref: '## P0', question: 'q', why: 'w' },
        ],
      }
    );
    const cfg: ReflexionConfig = {
      brief: 'test',
      mode: 'interview',
      maxRevisions: 0,
      runId: 'run-from-caller',
    };
    const res = await runReflexion(runner, cfg);
    expect(res.runId).toBe('run-from-caller');
    expect(res.interview?.runId).toBe('run-from-caller');
  });

  it('keeps the project and intent phase of a resumed run in every save', async () => {
    const runner = createMockRunner();
    const mockStore = {
      load: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const state: ReflexionStateV2 = {
      version: 2,
      runId: 'run-1',
      brief: 'b',
      phase: 'AWAITING_ANSWERS',
      plan: '## P0\nplan',
      critiques: [],
      revision: 0,
      params: { passThreshold: 8, maxRevisions: 0, maxStructuralRepairs: 1 },
      usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      intentPhase: 'plan',
      projectName: 'my-project',
    };
    await runReflexion(
      runner,
      { brief: 'b', mode: 'auto', stateStore: mockStore },
      undefined,
      state
    );
    const saved = mockStore.save.mock.calls.map(([s]: [ReflexionStateV2]) => s);
    expect(saved.length).toBeGreaterThan(0);
    for (const s of saved) {
      expect(s.projectName).toBe('my-project');
      expect(s.intentPhase).toBe('plan');
    }
  });

  it('state persistence', async () => {
    const runner = createMockRunner();
    const mockStore = {
      load: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const cfg: ReflexionConfig = {
      brief: 'test',
      mode: 'auto',
      stateStore: mockStore,
    };
    await runReflexion(runner, cfg);
    expect(mockStore.save).toHaveBeenCalled();
  });
});
