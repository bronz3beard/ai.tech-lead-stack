import { Handlers } from '../handlers';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Telemetry } from '../telemetry';
import { KiService } from 'knowledge-items';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { runnerFromEnv } from '../../lib/ai/reflexion/providers-env';
import {
  resumeReflexion,
  runReflexion,
  type StepEvent,
} from '../../lib/ai/reflexion/engine';
import { mcpEventClient } from '../event-client';
import { FileStateStore } from '../../lib/ai/reflexion/state-store';
import type { ReflexionStateV2 } from '../../lib/ai/reflexion/schema';

jest.mock('../telemetry');
jest.mock('../../lib/skills/fs-service');
jest.mock('knowledge-items');
jest.mock('../../lib/skills/alignment-service');
jest.mock('../event-client', () => ({
  mcpEventClient: { send: jest.fn().mockResolvedValue(true) },
}));

jest.mock('../../lib/ai/reflexion/engine', () => ({
  runReflexion: jest.fn().mockResolvedValue({
    runId: 'run-1',
    verdict: 'APPROVED',
  }),
  resumeReflexion: jest.fn(),
}));

jest.mock('../../lib/ai/reflexion/providers-env', () => {
  const actual = jest.requireActual('../../lib/ai/reflexion/providers-env');
  return {
    ...actual,
    runnerFromEnv: jest
      .fn()
      .mockImplementation((opts) => actual.runnerFromEnv(opts)),
  };
});

describe('Handlers.handleReflexionLoop uses the local environment only', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.MODEL_PLANNER;
    delete process.env.MODEL_AUDITOR;
    delete process.env.MODEL_ADJUDICATOR;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.GEMINI_API_KEY = 'test-key';
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  const newHandlers = () =>
    new Handlers(
      new FileSystemService('root') as jest.Mocked<FileSystemService>,
      new Telemetry() as jest.Mocked<Telemetry>,
      new AlignmentService('root') as jest.Mocked<AlignmentService>,
      new KiService() as jest.Mocked<KiService>
    );

  it('takes models and keys from the environment, with no user or project', async () => {
    // Not a Claude model: byo needs the planner and the Claude critic from two vendors.
    process.env.MODEL_PLANNER = 'gemini-3.7-flash';

    const res = await newHandlers().handleReflexionLoop({
      brief: 'Implement a new feature in the codebase',
      projectName: 'my-project',
    });

    expect(res.isError).toBeFalsy();
    expect(runnerFromEnv).toHaveBeenCalledWith({ tier: 'byo' });
    const callResult = (runnerFromEnv as jest.Mock).mock.results[0].value;
    expect(callResult.models.creator).toBe('gemini-3.7-flash');
  });

  it('refuses a cost limit when a model has no price, and starts nothing', async () => {
    process.env.MODEL_PLANNER = 'mistral/x';
    process.env.MISTRAL_BASE_URL = 'http://mistral.example/v1';
    process.env.MISTRAL_API_KEY = 'test-key';

    const res = await newHandlers().handleReflexionLoop({
      brief: 'Implement a new feature in the codebase',
      budget: { maxCostUsd: 1 },
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('no price is known for mistral/x');
    expect(res.content[0].text).toContain(
      'To run without a cost limit: call reflexion_loop without budget.maxCostUsd.'
    );
    expect(runReflexion).not.toHaveBeenCalled();
  });

  it.each([
    [
      { maxCostUsd: 0 },
      'budget.maxCostUsd must be a number above 0, for example 3. It is 0.',
    ],
    [
      { maxCostUsd: 'abc' },
      'budget.maxCostUsd must be a number above 0, for example 3. It is "abc".',
    ],
    [{ maxCostUsd: -1 }, 'budget.maxCostUsd must be a number above 0'],
    [
      { maxTotalTokens: 1.5 },
      'budget.maxTotalTokens must be a whole number above 0, for example 200000. It is 1.5.',
    ],
    [
      { maxWallClockMs: 0 },
      'budget.maxWallClockMs must be a whole number above 0, for example 600000. It is 0.',
    ],
    ['3', 'budget must be an object such as { "maxCostUsd": 3 }. It is "3".'],
    [
      { maxCostUSD: 3, maxTotalTokens: 9 },
      'budget.maxCostUSD is not a limit this tool knows. Use maxCostUsd, maxTotalTokens or maxWallClockMs.',
    ],
  ])('refuses the budget %j before any call or save', async (budget, text) => {
    const save = jest.spyOn(FileStateStore.prototype, 'save');

    const res = await newHandlers().handleReflexionLoop({ brief: 'b', budget });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(text);
    expect(res.content[0].text).toContain(
      'Fix it, or leave it out to run without that limit.'
    );
    expect(runReflexion).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses a REFLEXION_MAX_WALLCLOCK_MS it cannot read on the local tier', async () => {
    process.env.REFLEXION_MAX_WALLCLOCK_MS = '10m';

    const res = await newHandlers().handleReflexionLoop({
      brief: 'b',
      tier: 'local',
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(
      'REFLEXION_MAX_WALLCLOCK_MS must be a whole number above 0, for example 600000. It is "10m".'
    );
    expect(runReflexion).not.toHaveBeenCalled();
  });

  it('hands the local tier to the engine, which caps the passes by it', async () => {
    process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
    process.env.LOCAL_MODEL_NAME = 'qwen3:8b';

    await newHandlers().handleReflexionLoop({ brief: 'b', tier: 'local' });

    expect(runReflexion).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tier: 'local' }),
      expect.any(Function),
      expect.any(Object)
    );
  });

  // The subscription tiers run in the editor, with no API keys.
  it.each([
    ['sub-pro', 'Load the skill reflexion-loop-sub-pro with get_skills'],
    ['sub-max', 'Load the skill reflexion-loop-sub-max with get_skills'],
    ['pro', 'tier must be "byo" or "local". It is "pro".'],
  ])('refuses the tier %s before any call or save', async (tier, text) => {
    const save = jest.spyOn(FileStateStore.prototype, 'save');

    const res = await newHandlers().handleReflexionLoop({ brief: 'b', tier });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(text);
    // The agent may have no slash commands (a gateway need not pass prompts on).
    expect(res.content[0].text).not.toContain('/tls:');
    expect(runReflexion).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['a string', '{"directive":"approve"}'],
    ['a list', []],
    ['decisions that are not a list', { decisions: 'q1: yes' }],
    ['a directive it does not know', { directive: 'go' }],
  ])('reflexion_resume refuses answers that are %s', async (_, answers) => {
    const load = jest.spyOn(FileStateStore.prototype, 'load');

    const res = await newHandlers().handleReflexionResume({
      runId: 'r',
      answers,
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(
      'answers must be an object such as { "decisions": [{ "id": "q1", "answer": "yes" }] } or { "directive": "approve" }.'
    );
    expect(load).not.toHaveBeenCalled();
  });

  it.each([
    ['the tier the run started on', 'local', 'local'],
    ['byo for a run saved with no tier', undefined, 'byo'],
  ])('reflexion_resume builds the runner for %s', async (_, saved, tier) => {
    jest
      .spyOn(FileStateStore.prototype, 'load')
      .mockResolvedValueOnce({ params: {}, tier: saved } as ReflexionStateV2);

    await newHandlers().handleReflexionResume({
      runId: 'r',
      answers: { directive: 'approve' },
    });

    expect(runnerFromEnv).toHaveBeenCalledWith(
      expect.objectContaining({ tier })
    );
  });

  it('reflexion_resume says the limit was reached before it, in place of the verdict', async () => {
    jest
      .spyOn(FileStateStore.prototype, 'load')
      .mockResolvedValueOnce({ revision: 0, params: {} } as ReflexionStateV2);
    (resumeReflexion as jest.Mock).mockResolvedValueOnce({
      runId: 'r',
      verdict: 'Budget exceeded during section refinement',
      stopReason: 'budget-exceeded',
      limitReachedBefore: { kind: 'tokens', spent: 5000, limit: 3000 },
    });

    const res = await newHandlers().handleReflexionResume({
      runId: 'r',
      answers: { decisions: [{ id: 'q', answer: 'x' }] },
    });

    expect(res.content[0].text).toBe(
      'Run ID: r\nThis run has already used 5,000 tokens of its 3,000-token limit, over all sessions. The reflexion_resume tool takes no limit: to go on, resume the run with the reflexion command and a higher --max-tokens, or start a new run.\n'
    );
  });

  it('reflexion_status says the cost is unknown for a run with unpriced models', async () => {
    const usage = { totalTokens: 9, costUsd: 0, unpricedModels: ['mistral/x'] };
    const state = { runId: 'r', phase: 'CRITIQUE', revision: 0, critiques: [] };
    jest.spyOn(FileStateStore.prototype, 'load').mockResolvedValueOnce({
      ...state,
      usage,
    } as unknown as ReflexionStateV2);

    const res = await newHandlers().handleReflexionStatus({ runId: 'r' });

    expect(res.content[0].text).toContain(
      'Cost unknown: no price is known for mistral/x.'
    );
  });

  it('reflexion_status gives the spending of all sessions when it was recorded', async () => {
    const allSessions = { totalTokens: 3500, costUsd: 3.5 };
    const state = { runId: 'r', phase: 'CRITIQUE', revision: 0, critiques: [] };
    jest.spyOn(FileStateStore.prototype, 'load').mockResolvedValueOnce({
      ...state,
      usage: { totalTokens: 1000, costUsd: 1, allSessions },
    } as unknown as ReflexionStateV2);

    const res = await newHandlers().handleReflexionStatus({ runId: 'r' });

    expect(res.content[0].text).toBe(
      'Run ID: r\nPhase: CRITIQUE\nRevision: 0\nLast Score: N/A\nSpent over all sessions of this run: $3.50 and 3,500 tokens.'
    );
  });

  it('reflexion_status says which costs were estimated', async () => {
    const rate = { inputUsdPerMTok: 5, outputUsdPerMTok: 25 };
    const model = { basis: 'same-model', from: 'claude-opus-4-6' };
    const estimatedModels = [{ id: 'acme/o', ...model, high: rate }];
    const state = { runId: 'r', phase: 'CRITIQUE', revision: 0, critiques: [] };
    jest.spyOn(FileStateStore.prototype, 'load').mockResolvedValueOnce({
      ...state,
      usage: { totalTokens: 9, costUsd: 0.1, estimatedModels },
    } as unknown as ReflexionStateV2);

    const res = await newHandlers().handleReflexionStatus({ runId: 'r' });

    expect(res.content[0].text).toContain(
      '\nCost estimated: these models are not in the price list under the name used. acme/o was counted at the listed price of claude-opus-4-6.'
    );
  });

  it('labels each step with the project name it was given', async () => {
    const step: StepEvent = { phase: 'generate', revision: 1 };
    (runReflexion as jest.Mock).mockImplementationOnce(
      async (_runner, _cfg, onStep: (e: StepEvent) => void) => {
        onStep(step);
        return { runId: 'run-1', verdict: 'APPROVED' };
      }
    );

    await newHandlers().handleReflexionLoop({
      brief: 'Implement a new feature in the codebase',
      projectName: 'my-project',
    });

    expect(mcpEventClient.send).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ projectName: 'my-project' }),
      })
    );
  });

  describe('tier enforcement', () => {
    it('returns a structured refusal payload when tier ceiling is exceeded', async () => {
      const mockFsService = new FileSystemService(
        'root'
      ) as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService(
        'root'
      ) as jest.Mocked<AlignmentService>;

      const handlers = new Handlers(
        mockFsService,
        mockTelemetry,
        mockAlignmentService,
        mockKiService
      );

      // A local task with a Risk-2 signal
      const res = await handlers.handleReflexionLoop({
        brief: 'Implement a new feature',
        tier: 'local',
        sizeScore: 2,
        riskSignals: ['auth migration'],
      });

      expect(res.isError).toBeFalsy(); // It's a structured response, not a throw

      const parsedContent = JSON.parse(res.content[0].text);
      expect(parsedContent.refused).toBe(true);
      expect(parsedContent.escalateTo).toBe('sub-pro');
      expect(parsedContent.reason).toContain('risk level 2');
    });
  });

  describe('get_skills and plan_pipeline', () => {
    it('appends graph footer to get_skills', async () => {
      const mockFsService = new FileSystemService(
        'root'
      ) as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService(
        'root'
      ) as jest.Mocked<AlignmentService>;

      mockFsService.readSkill.mockResolvedValue({
        content: 'description: Test\ncost: 0\n---\nSkill content',
        path: '/test.md',
        fromToolbox: true,
      });
      mockFsService.loadGraphForSkill.mockResolvedValue({
        nodes: [
          {
            name: 'test-skill',
            phase: 'plan',
            kind: 'skill',
            domain: 'eng',
            targets: ['api'],
          },
        ],
        edges: [
          { from: 'test-skill', to: 'next-skill', type: 'suggests' },
          { from: 'test-skill', to: 'req-skill', type: 'requires' },
        ],
        artifactFlow: [
          { type: 'spec', consumedBy: ['plan'] },
          { type: 'plan-doc', emittedBy: ['plan'] },
        ],
      });

      mockTelemetry.withAnalytics.mockImplementation(
        async (a, b, c, d, e, cb) => cb()
      );

      const handlers = new Handlers(
        mockFsService,
        mockTelemetry,
        mockAlignmentService,
        mockKiService
      );
      const res = await handlers.handleGetSkill('get_skills', {
        skillName: 'test-skill',
      });

      expect(res.isError).toBeFalsy();
      const text = res.content[0].text;
      expect(text).toContain('[GRAPH] phase=plan kind=skill domain=eng');
      expect(text).toContain('requires=[req-skill]');
      expect(text).toContain('suggests=[next-skill]');
      expect(text).toContain('consumes=[spec]');
      expect(text).toContain('emits=[plan-doc]');
      expect(text).toContain('targets=[api]');
    });

    it.each([
      ['story', { story: 5 }],
      ['slice', { slice: { text: 'x' } }],
      ['reason', { reason: ['ready'] }],
      ['actorType', { actorType: ['USER'] }],
      ['sessionId', { sessionId: 7 }],
    ])('get_skills refuses a %s that is not text', async (field, extra) => {
      const fsService = new FileSystemService(
        'root'
      ) as jest.Mocked<FileSystemService>;
      fsService.readSkill.mockResolvedValue({
        content: '---\ncost: 0\n---\nSkill content',
        path: '/test.md',
        fromToolbox: true,
      });
      const kiService = new KiService() as jest.Mocked<KiService>;
      const handlers = new Handlers(
        fsService,
        new Telemetry() as jest.Mocked<Telemetry>,
        new AlignmentService('root') as jest.Mocked<AlignmentService>,
        kiService
      );

      const res = await handlers.handleGetSkill('get_skills', {
        skillName: 'test-skill',
        ...extra,
      });

      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain(`→ at ${field}`);
      expect(kiService.upsertKnowledgeItem).not.toHaveBeenCalled();
    });

    it('appends injected policies when present in frontmatter', async () => {
      const mockFsService = new FileSystemService(
        'root'
      ) as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService(
        'root'
      ) as jest.Mocked<AlignmentService>;

      mockFsService.readSkill.mockResolvedValue({
        content: '---\npolicies: [four-pillars]\n---\nSkill content',
        path: '/test.md',
        fromToolbox: true,
      });
      mockFsService.loadGraphForSkill.mockResolvedValue({ nodes: [] });
      mockFsService.resolvePolicies.mockResolvedValue(
        '> **Methodology Alignment**: test pillars'
      );

      mockTelemetry.withAnalytics.mockImplementation(
        async (a, b, c, d, e, cb) => cb()
      );

      const handlers = new Handlers(
        mockFsService,
        mockTelemetry,
        mockAlignmentService,
        mockKiService
      );
      const res = await handlers.handleGetSkill('get_skills', {
        skillName: 'test-skill',
      });

      expect(res.isError).toBeFalsy();
      const text = res.content[0].text;
      expect(text).toContain('## Injected policies');
      expect(text).toContain('> **Methodology Alignment**: test pillars');
      expect(mockFsService.resolvePolicies).toHaveBeenCalledWith([
        'four-pillars',
      ]);
    });

    it('returns ordered phases from plan_pipeline', async () => {
      const mockFsService = new FileSystemService(
        'root'
      ) as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService(
        'root'
      ) as jest.Mocked<AlignmentService>;

      mockFsService.loadGraph.mockResolvedValue({
        nodes: [
          { name: 'spec-skill', phase: 'specify' },
          { name: 'plan-skill', phase: 'plan' },
          { name: 'build-skill', phase: 'build' },
        ],
        edges: [],
        artifactFlow: [
          { type: 'spec', emittedBy: ['specify'] },
          { type: 'plan-doc', emittedBy: ['plan'] },
        ],
      });

      mockTelemetry.withAnalytics.mockImplementation(
        async (a, b, c, d, e, cb) => cb()
      );

      const handlers = new Handlers(
        mockFsService,
        mockTelemetry,
        mockAlignmentService,
        mockKiService
      );
      const res = await handlers.handlePlanPipeline({ intent: 'test' });

      expect(res.isError).toBeFalsy();
      const text = res.content[0].text;
      expect(text).toContain('Phase specify: [spec-skill] -> emits [spec]');
      expect(text).toContain('Phase plan: [plan-skill] -> emits [plan-doc]');
      expect(text).toContain('Phase build: [build-skill] -> emits [none]');

      // Check order
      const idxSpecify = text.indexOf('Phase specify');
      const idxPlan = text.indexOf('Phase plan');
      const idxBuild = text.indexOf('Phase build');
      expect(idxSpecify).toBeLessThan(idxPlan);
      expect(idxPlan).toBeLessThan(idxBuild);
    });

    describe('model class floors and LOCAL_SKILL_CLASS_OVERRIDES', () => {
      const envKeys = ['LOCAL_MODEL_CLASS', 'LOCAL_SKILL_CLASS_OVERRIDES'];
      const saved: Record<string, string | undefined> = {};

      beforeEach(() => {
        for (const key of envKeys) saved[key] = process.env[key];
        for (const key of envKeys) delete process.env[key];
      });

      afterEach(() => {
        for (const key of envKeys) {
          if (saved[key] === undefined) delete process.env[key];
          else process.env[key] = saved[key];
        }
      });

      const planWith = async (env: Record<string, string>) => {
        Object.assign(process.env, env);
        const mockFsService = new FileSystemService(
          'root'
        ) as jest.Mocked<FileSystemService>;
        const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
        const mockKiService = new KiService() as jest.Mocked<KiService>;
        const mockAlignmentService = new AlignmentService(
          'root'
        ) as jest.Mocked<AlignmentService>;
        mockFsService.loadGraph.mockResolvedValue({
          nodes: [
            {
              name: 'quick-plan',
              phase: 'plan',
              minModelClass: 'mid',
              targets: ['local'],
            },
            {
              name: 'light-plan',
              phase: 'plan',
              minModelClass: 'small',
              targets: ['local'],
            },
          ],
          edges: [],
          artifactFlow: [],
        });
        mockTelemetry.withAnalytics.mockImplementation(
          async (a, b, c, d, e, cb) => cb()
        );
        const handlers = new Handlers(
          mockFsService,
          mockTelemetry,
          mockAlignmentService,
          mockKiService
        );
        return handlers.handlePlanPipeline({ intent: 'test' });
      };

      it('leaves out a skill whose floor is above LOCAL_MODEL_CLASS', async () => {
        const res = await planWith({ LOCAL_MODEL_CLASS: 'small' });
        expect(res.content[0].text).toContain('[light-plan]');
        expect(res.content[0].text).not.toContain('quick-plan');
      });

      it('an override can lower a floor so the skill is offered', async () => {
        const res = await planWith({
          LOCAL_MODEL_CLASS: 'small',
          LOCAL_SKILL_CLASS_OVERRIDES: 'quick-plan=small',
        });
        expect(res.content[0].text).toContain('quick-plan');
      });

      it('an override can raise a floor so the skill is left out', async () => {
        const res = await planWith({
          LOCAL_MODEL_CLASS: 'mid',
          LOCAL_SKILL_CLASS_OVERRIDES: 'light-plan=large',
        });
        expect(res.content[0].text).toContain('[quick-plan]');
        expect(res.content[0].text).not.toContain('light-plan');
      });

      it('has no effect while LOCAL_MODEL_CLASS is unset', async () => {
        const res = await planWith({
          LOCAL_SKILL_CLASS_OVERRIDES: 'light-plan=large',
        });
        expect(res.content[0].text).toContain('quick-plan, light-plan');
      });

      it('returns an error, not an empty plan, for an unknown LOCAL_MODEL_CLASS', async () => {
        const res = await planWith({ LOCAL_MODEL_CLASS: 'medium' });
        expect(res.isError).toBe(true);
        expect(res.content[0].text).toContain('LOCAL_MODEL_CLASS: "medium"');
      });

      it('returns an error for a malformed override', async () => {
        const res = await planWith({
          LOCAL_MODEL_CLASS: 'mid',
          LOCAL_SKILL_CLASS_OVERRIDES: 'quick-plan=huge',
        });
        expect(res.isError).toBe(true);
        expect(res.content[0].text).toContain('LOCAL_SKILL_CLASS_OVERRIDES');
      });

      it('returns an error for an override naming an unknown skill', async () => {
        const res = await planWith({
          LOCAL_MODEL_CLASS: 'mid',
          LOCAL_SKILL_CLASS_OVERRIDES: 'quik-plan=small',
        });
        expect(res.isError).toBe(true);
        expect(res.content[0].text).toContain('no skill named "quik-plan"');
      });
    });
  });
});

describe('the reflexion tools check their arguments', () => {
  const handlers = () =>
    new Handlers(
      new FileSystemService('root') as jest.Mocked<FileSystemService>,
      new Telemetry() as jest.Mocked<Telemetry>,
      new AlignmentService('root') as jest.Mocked<AlignmentService>,
      new KiService() as jest.Mocked<KiService>
    );
  const saved = { ...process.env };
  let save: jest.SpyInstance;
  let load: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    // Enough to start a run, so only the bad argument can stop it.
    process.env.MODEL_PLANNER = 'gemini-3.7-flash';
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.GEMINI_API_KEY = 'test-key';
    save = jest.spyOn(FileStateStore.prototype, 'save').mockResolvedValue();
    load = jest.spyOn(FileStateStore.prototype, 'load').mockResolvedValue(null);
  });
  afterEach(() => {
    process.env = { ...saved };
    save.mockRestore();
    load.mockRestore();
  });

  it.each([
    ['maxRevisions', { maxRevisions: '9' }],
    ['maxRevisions', { maxRevisions: -1 }],
    ['passThreshold', { passThreshold: 11 }],
    ['mode', { mode: 'fast' }],
    ['stack', { stack: { next: '16' } }],
    ['riskSignals', { riskSignals: 'auth' }],
    ['projectName', { projectName: 5 }],
    ['brief', { brief: '  ' }],
    ['brief', { brief: 5 }],
  ])(
    'reflexion_loop names a bad %s and starts no run: %j',
    async (field, bad) => {
      const res = await handlers().handleReflexionLoop({
        brief: 'Add a page',
        ...bad,
      });
      expect(runReflexion).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain(`→ at ${field}`);
    }
  );

  it('reflexion_loop takes null, and an empty mode, as not given', async () => {
    const res = await handlers().handleReflexionLoop({
      brief: 'Add a page',
      stack: null,
      maxRevisions: null,
      passThreshold: null,
      mode: '',
      tier: null,
      budget: null,
      sizeScore: null,
      riskSignals: null,
      projectName: null,
    });
    expect(res.content[0].text).toContain('started asynchronously');
    expect(jest.mocked(runReflexion).mock.calls[0][1]).toMatchObject({
      stack: '',
      maxRevisions: 3,
      passThreshold: 8,
      mode: 'interview',
    });
    const refused = await handlers().handleReflexionLoop({ brief: null });
    expect(refused.content[0].text).toContain('→ at brief');
  });

  it.each([null, ''])(
    'reflexion_status and reflexion_resume take stateDir %j as not given',
    async (stateDir) => {
      const args = { runId: 'run-1', stateDir };
      const status = await handlers().handleReflexionStatus(args);
      expect(status.content[0].text).toBe(
        'Run ID run-1 not found in .reflexion-out.'
      );
      const answers = { directive: 'approve' };
      const resumed = await handlers().handleReflexionResume({
        ...args,
        answers,
      });
      expect(resumed.content[0].text).toBe(
        'Run state not found in .reflexion-out'
      );
    }
  );

  it.each([
    ['runId', { runId: 5 }],
    ['stateDir', { runId: 'run-1', stateDir: ['x'] }],
  ])(
    'reflexion_resume and reflexion_status name a bad %s and read no run',
    async (field, args) => {
      const answers = { directive: 'approve' };
      for (const res of [
        await handlers().handleReflexionStatus(args),
        await handlers().handleReflexionResume({ ...args, answers }),
      ]) {
        expect(res.isError).toBe(true);
        expect(res.content[0].text).toContain(`→ at ${field}`);
      }
      expect(load).not.toHaveBeenCalled();
    }
  );
});

describe('plan_pipeline and verify_mission_alignment check their arguments', () => {
  const setUp = () => {
    const fsService = new FileSystemService(
      'root'
    ) as jest.Mocked<FileSystemService>;
    fsService.loadGraph.mockResolvedValue({
      nodes: [{ name: 'plan-skill', phase: 'plan', targets: ['web'] }],
    });
    const telemetry = new Telemetry() as jest.Mocked<Telemetry>;
    telemetry.withAnalytics.mockImplementation(async (_s, _p, _m, _a, _c, fn) =>
      fn()
    );
    const alignment = new AlignmentService(
      'root'
    ) as jest.Mocked<AlignmentService>;
    const handlers = new Handlers(
      fsService,
      telemetry,
      alignment,
      new KiService() as jest.Mocked<KiService>
    );
    return { handlers, alignment };
  };

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['targets', { intent: 'test', targets: 'web' }],
    ['targets[0]', { intent: 'test', targets: [1] }],
    ['domain', { intent: 'test', domain: ['eng'] }],
    ['intent', { intent: { text: 'test' } }],
    ['intent', {}],
  ])('plan_pipeline names a bad %s: %j', async (field, args) => {
    const res = await setUp().handlers.handlePlanPipeline(args);
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(`→ at ${field}`);
  });

  it('plan_pipeline takes null targets and domain as not given', async () => {
    const res = await setUp().handlers.handlePlanPipeline({
      intent: 'test',
      targets: null,
      domain: null,
    });
    expect(res.content[0].text).toContain('Phase plan: [plan-skill]');
  });

  it('verify_mission_alignment records nothing for an agent that is not text', async () => {
    const { handlers, alignment } = setUp();
    const res = await handlers.handleVerifyMissionAlignment({
      agent: { name: 'x' },
      projectName: 'demo',
    });
    expect(alignment.recordAlignment).not.toHaveBeenCalled();
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toBe(
      'Error: Please provide both "agent" and "projectName" to align.'
    );
  });
});

describe('knowledge item tools check their arguments', () => {
  const store = () => {
    const kiService = new KiService() as jest.Mocked<KiService>;
    const handlers = new Handlers(
      new FileSystemService('root') as jest.Mocked<FileSystemService>,
      new Telemetry() as jest.Mocked<Telemetry>,
      new AlignmentService('root') as jest.Mocked<AlignmentService>,
      kiService
    );
    return { handlers, kiService };
  };
  const item = {
    slug: 'a-note',
    summary: 'A note',
    artifacts: [{ name: 'note.md', content: '' }],
  };

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['artifacts', { ...item, artifacts: 'x' }],
    ['artifacts[0].content', { ...item, artifacts: [{ name: 'note.md' }] }],
    ['tags', { ...item, tags: 'auth' }],
    ['slug', { ...item, slug: undefined }],
  ])(
    'create_knowledge_item names a bad %s and saves nothing',
    async (field, args) => {
      const { handlers, kiService } = store();
      const res = await handlers.handleCreateKnowledgeItem(args);
      expect(kiService.upsertKnowledgeItem).not.toHaveBeenCalled();
      expect(res.isError).toBe(true);
      expect(res.content[0]).toMatchObject({
        text: expect.stringContaining(`→ at ${field}`),
      });
    }
  );

  it('takes null in an optional field as not given, never in a required one', async () => {
    const { handlers, kiService } = store();
    kiService.listKnowledgeItemsReport.mockResolvedValue({
      items: [],
      total: 0,
      nextOffset: null,
    } as never);
    const listed = await handlers.handleListKnowledgeItems({ limit: null });
    expect(listed.isError).toBeFalsy();
    await handlers.handleApproveKnowledgeItem({
      slug: 'a-note',
      status: 'draft',
      by: null,
    });
    expect(kiService.setApproval).toHaveBeenCalledWith(
      'a-note',
      'draft',
      undefined
    );
    kiService.upsertKnowledgeItem.mockRejectedValue(new Error('stop here'));
    const none = { references: null, tags: null, projectName: null };
    await handlers.handleCreateKnowledgeItem({ ...item, ...none });
    expect(kiService.upsertKnowledgeItem).toHaveBeenCalledWith({
      ...item,
      references: undefined,
      tags: undefined,
      projectName: undefined,
    });
    const refused = await handlers.handleCreateKnowledgeItem({
      ...item,
      summary: null,
    });
    expect(refused.content[0]).toMatchObject({
      text: expect.stringContaining('→ at summary'),
    });
  });

  it('approve_knowledge_item names a bad status and changes nothing', async () => {
    const { handlers, kiService } = store();
    const res = await handlers.handleApproveKnowledgeItem({
      slug: 'a-note',
      status: 'yes',
    });
    expect(kiService.setApproval).not.toHaveBeenCalled();
    expect(res.isError).toBe(true);
    expect(res.content[0]).toMatchObject({
      text: expect.stringContaining('→ at status'),
    });
  });

  it('read_knowledge_item names a bad slug and reads nothing', async () => {
    const { handlers, kiService } = store();
    const res = await handlers.handleReadKnowledgeItem({ slug: ['a-note'] });
    expect(kiService.readKnowledgeItem).not.toHaveBeenCalled();
    expect(res.isError).toBe(true);
    expect(res.content[0]).toMatchObject({
      text: expect.stringContaining('→ at slug'),
    });
  });
});

describe('Handlers.evaluateHooks', () => {
  const originalCwd = process.cwd;
  let tmpDir = '';

  beforeAll(() => {
    const os = require('os');
    const fsSync = require('fs');
    const path = require('path');
    tmpDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'hooks-test-'));
    fsSync.mkdirSync(path.join(tmpDir, '.ai', 'hooks'), { recursive: true });
    fsSync.writeFileSync(
      path.join(tmpDir, '.ai', 'hooks', 'no-ai-approve-deploy.json'),
      JSON.stringify({
        id: 'no-ai-approve-deploy',
        appliesToPhase: ['deploy'],
        condition: { actorTypeNot: 'USER' },
        action: 'block',
        message: 'AI blocked',
      })
    );
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.cwd = jest.fn().mockReturnValue(tmpDir);
  });

  afterAll(() => {
    process.cwd = originalCwd;
  });

  it('blocks AI actor for deploy phase skills', async () => {
    const mockFsService = new FileSystemService(
      'root'
    ) as jest.Mocked<FileSystemService>;
    const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
    const mockKiService = new KiService() as jest.Mocked<KiService>;
    const mockAlignmentService = new AlignmentService(
      'root'
    ) as jest.Mocked<AlignmentService>;

    mockFsService.loadGraph.mockResolvedValue({
      nodes: [{ id: 'deploy-skill', phase: 'deploy', kind: 'skill' }],
    });
    mockFsService.getRepoRoot.mockReturnValue(tmpDir);

    const handlers = new Handlers(
      mockFsService,
      mockTelemetry,
      mockAlignmentService,
      mockKiService
    );

    const result = await handlers.evaluateHooks('get_skills', {
      skillName: 'deploy-skill',
      actorType: 'AGENT',
    });

    expect(result.allowed).toBe(false);
    expect(result.refusalPayload).toBeDefined();
    expect(result.refusalPayload.content[0].text).toContain('AI blocked');
  });

  it('allows USER actor for deploy phase skills', async () => {
    const mockFsService = new FileSystemService(
      'root'
    ) as jest.Mocked<FileSystemService>;
    const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
    const mockKiService = new KiService() as jest.Mocked<KiService>;
    const mockAlignmentService = new AlignmentService(
      'root'
    ) as jest.Mocked<AlignmentService>;

    mockFsService.loadGraph.mockResolvedValue({
      nodes: [{ id: 'deploy-skill', phase: 'deploy', kind: 'skill' }],
    });

    const handlers = new Handlers(
      mockFsService,
      mockTelemetry,
      mockAlignmentService,
      mockKiService
    );

    const result = await handlers.evaluateHooks('get_skills', {
      skillName: 'deploy-skill',
      actorType: 'USER',
    });

    expect(result.allowed).toBe(true);
    expect(result.refusalPayload).toBeUndefined();
  });
});
