import { Handlers } from '../handlers';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Telemetry } from '../telemetry';
import { KiService } from '../../lib/ki/ki-service';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { prisma } from '../../lib/prisma';
import { runnerFromEnv } from '../../lib/ai/reflexion/providers-env';


jest.mock('../telemetry');
jest.mock('../../lib/skills/fs-service');
jest.mock('../../lib/ki/ki-service');
jest.mock('../../lib/skills/alignment-service');

jest.mock('../../lib/prisma', () => ({
  prisma: {
    user: {
      findFirst: jest.fn(),
    },
    project: {
      findFirst: jest.fn(),
    },
  },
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
      .mockImplementation((ctx) => actual.runnerFromEnv(ctx)),
  };
});

describe('Handlers.handleReflexionLoop project model routing', () => {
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

  it('uses Project.settings.modelRouting.planner when projectName resolves', async () => {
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

    (prisma.project.findFirst as jest.Mock).mockResolvedValue({
      id: 'proj-123',
      name: 'my-project',
      settings: {
        modelRouting: {
          planner: 'claude-opus-4-6',
        },
      },
    });

    const res = await handlers.handleReflexionLoop({
      brief: 'Implement a new feature in the codebase',
      projectName: 'my-project',
    });

    expect(res.isError).toBeFalsy();
    expect(runnerFromEnv).toHaveBeenCalledWith(
      expect.objectContaining({
        project: expect.objectContaining({
          id: 'proj-123',
          settings: {
            modelRouting: {
              planner: 'claude-opus-4-6',
            },
          },
        }),
      })
    );

    const callResult = (runnerFromEnv as jest.Mock).mock.results[0].value;
    expect(callResult.models.creator).toBe('claude-opus-4-6');
  });

  describe('tier enforcement', () => {
    it('returns a structured refusal payload when tier ceiling is exceeded', async () => {
      const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;

      const handlers = new Handlers(
        mockFsService,
        mockTelemetry,
        mockAlignmentService,
        mockKiService
      );

      // A sub-pro task with a Risk-2 signal
      const res = await handlers.handleReflexionLoop({
        brief: 'Implement a new feature',
        tier: 'sub-pro',
        sizeScore: 2,
        riskSignals: ['auth migration']
      });

      expect(res.isError).toBeFalsy(); // It's a structured response, not a throw
      
      const parsedContent = JSON.parse(res.content[0].text);
      expect(parsedContent.refused).toBe(true);
      expect(parsedContent.escalateTo).toBe('sub-max');
      expect(parsedContent.reason).toContain('risk level 2');
    });
  });

  describe('get_skill and plan_pipeline', () => {
    it('appends graph footer to get_skill', async () => {
      const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;

      mockFsService.readSkill.mockResolvedValue({
        content: 'description: Test\ncost: 0\n---\nSkill content',
        path: '/test.md'
      });
      mockFsService.loadGraph.mockResolvedValue({
        nodes: [{ name: 'test-skill', phase: 'plan', kind: 'skill', domain: 'eng', targets: ['api'] }],
        edges: [
          { from: 'test-skill', to: 'next-skill', type: 'suggests' },
          { from: 'test-skill', to: 'req-skill', type: 'requires' }
        ],
        artifactFlow: [
          { type: 'spec', consumedBy: ['plan'] },
          { type: 'plan-doc', emittedBy: ['plan'] }
        ]
      });

      mockTelemetry.withAnalytics.mockImplementation(async (a, b, c, d, e, cb) => cb());

      const handlers = new Handlers(mockFsService, mockTelemetry, mockAlignmentService, mockKiService);
      const res = await handlers.handleGetSkill('get_test_skill', { skillName: 'test-skill' });
      
      expect(res.isError).toBeFalsy();
      const text = res.content[0].text;
      expect(text).toContain('[GRAPH] phase=plan kind=skill domain=eng');
      expect(text).toContain('requires=[req-skill]');
      expect(text).toContain('suggests=[next-skill]');
      expect(text).toContain('consumes=[spec]');
      expect(text).toContain('emits=[plan-doc]');
      expect(text).toContain('targets=[api]');
    });

    it('appends injected policies when present in frontmatter', async () => {
      const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;

      mockFsService.readSkill.mockResolvedValue({
        content: '---\npolicies: [four-pillars]\n---\nSkill content',
        path: '/test.md'
      });
      mockFsService.loadGraph.mockResolvedValue({ nodes: [] });
      mockFsService.resolvePolicies.mockResolvedValue('> **Methodology Alignment**: test pillars');

      mockTelemetry.withAnalytics.mockImplementation(async (a, b, c, d, e, cb) => cb());

      const handlers = new Handlers(mockFsService, mockTelemetry, mockAlignmentService, mockKiService);
      const res = await handlers.handleGetSkill('get_test_skill', { skillName: 'test-skill' });
      
      expect(res.isError).toBeFalsy();
      const text = res.content[0].text;
      expect(text).toContain('## Injected policies');
      expect(text).toContain('> **Methodology Alignment**: test pillars');
      expect(mockFsService.resolvePolicies).toHaveBeenCalledWith(['four-pillars']);
    });

    it('returns ordered phases from plan_pipeline', async () => {
      const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
      const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
      const mockKiService = new KiService() as jest.Mocked<KiService>;
      const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;

      mockFsService.loadGraph.mockResolvedValue({
        nodes: [
          { name: 'spec-skill', phase: 'specify' },
          { name: 'plan-skill', phase: 'plan' },
          { name: 'build-skill', phase: 'build' }
        ],
        edges: [],
        artifactFlow: [
          { type: 'spec', emittedBy: ['specify'] },
          { type: 'plan-doc', emittedBy: ['plan'] }
        ]
      });

      mockTelemetry.withAnalytics.mockImplementation(async (a, b, c, d, e, cb) => cb());

      const handlers = new Handlers(mockFsService, mockTelemetry, mockAlignmentService, mockKiService);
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
        const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
        const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
        const mockKiService = new KiService() as jest.Mocked<KiService>;
        const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;
        mockFsService.loadGraph.mockResolvedValue({
          nodes: [
            { name: 'quick-plan', phase: 'plan', minModelClass: 'mid' },
            { name: 'light-plan', phase: 'plan', minModelClass: 'small' },
          ],
          edges: [],
          artifactFlow: [],
        });
        mockTelemetry.withAnalytics.mockImplementation(async (a, b, c, d, e, cb) => cb());
        const handlers = new Handlers(mockFsService, mockTelemetry, mockAlignmentService, mockKiService);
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

describe('Handlers.evaluateHooks', () => {
  const originalCwd = process.cwd;
  let tmpDir = '';

  beforeAll(() => {
    const os = require('os');
    const fsSync = require('fs');
    const path = require('path');
    tmpDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'hooks-test-'));
    fsSync.mkdirSync(path.join(tmpDir, '.ai', 'hooks'), { recursive: true });
    fsSync.writeFileSync(path.join(tmpDir, '.ai', 'hooks', 'no-ai-approve-deploy.json'), JSON.stringify({
      id: 'no-ai-approve-deploy',
      appliesToPhase: ['deploy'],
      condition: { actorTypeNot: 'USER' },
      action: 'block',
      message: 'AI blocked'
    }));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.cwd = jest.fn().mockReturnValue(tmpDir);
  });

  afterAll(() => {
    process.cwd = originalCwd;
  });

  it('blocks AI actor for deploy phase skills', async () => {
    const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
    const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
    const mockKiService = new KiService() as jest.Mocked<KiService>;
    const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;

    mockFsService.loadGraph.mockResolvedValue({
      nodes: [{ id: 'deploy-skill', phase: 'deploy', kind: 'skill' }]
    });

    const handlers = new Handlers(mockFsService, mockTelemetry, mockAlignmentService, mockKiService);
    
    const result = await handlers.evaluateHooks('get_skill', { skillName: 'deploy-skill', actorType: 'AGENT' });
    
    expect(result.allowed).toBe(false);
    expect(result.refusalPayload).toBeDefined();
    expect(result.refusalPayload.content[0].text).toContain('AI blocked');
  });

  it('allows USER actor for deploy phase skills', async () => {
    const mockFsService = new FileSystemService('root') as jest.Mocked<FileSystemService>;
    const mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
    const mockKiService = new KiService() as jest.Mocked<KiService>;
    const mockAlignmentService = new AlignmentService('root') as jest.Mocked<AlignmentService>;

    mockFsService.loadGraph.mockResolvedValue({
      nodes: [{ id: 'deploy-skill', phase: 'deploy', kind: 'skill' }]
    });

    const handlers = new Handlers(mockFsService, mockTelemetry, mockAlignmentService, mockKiService);
    
    const result = await handlers.evaluateHooks('get_skill', { skillName: 'deploy-skill', actorType: 'USER' });
    
    expect(result.allowed).toBe(true);
    expect(result.refusalPayload).toBeUndefined();
  });
});
