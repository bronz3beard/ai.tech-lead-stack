import { KiService } from 'knowledge-items';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

jest.mock('../telemetry');
jest.mock('../../lib/skills/fs-service');
jest.mock('../../lib/skills/alignment-service');
jest.mock('knowledge-items');

const makeHandlers = () => {
  const fsService = new FileSystemService(
    'root'
  ) as jest.Mocked<FileSystemService>;
  const telemetry = new Telemetry() as jest.Mocked<Telemetry>;
  const kiService = new KiService() as jest.Mocked<KiService>;
  jest
    .spyOn(telemetry, 'withAnalytics')
    .mockImplementation(async (_s, _p, _m, _a, _c, run) => run());
  fsService.readSkill.mockImplementation(async (name) => {
    if (name === 'first' || name === 'second') {
      return {
        content: `---\nname: ${name}\n---\n${name} body`,
        path: `${name}.md`,
        fromToolbox: true,
      };
    }
    return null;
  });
  fsService.loadGraphForSkill.mockResolvedValue({
    nodes: [],
    edges: [],
    artifactFlow: [],
  });
  fsService.resolvePolicies.mockResolvedValue('');
  fsService.getRepoRoot.mockReturnValue('root');
  const handlers = new Handlers(
    fsService,
    telemetry,
    new AlignmentService('root'),
    kiService
  );
  jest
    .spyOn(handlers, 'evaluateHooks')
    .mockImplementation(async (_tool, args) => {
      const name = args.skillName;
      if (typeof name !== 'string' || !['first', 'second'].includes(name)) {
        return { allowed: true };
      }
      return {
        allowed: true,
        found: {
          resolvedName: name,
          skill: {
            content: `---\nname: ${name}\n---\n${name} body`,
            fromToolbox: true,
          },
        },
      };
    });
  return { handlers, fsService, telemetry, kiService };
};

const publicArgs = {
  projectName: 'demo',
  model: 'model',
  agent: 'agent',
};

describe('get_skills multi-skill loading', () => {
  beforeEach(() => jest.clearAllMocks());

  it('loads every name in request order and keeps one telemetry event per skill', async () => {
    const { handlers, telemetry } = makeHandlers();
    const result = await handlers.handleGetSkills({
      names: ['second', 'first'],
      ...publicArgs,
    });

    expect(result.isError).toBe(false);
    expect(result.content.map((block) => block.text)).toEqual([
      expect.stringContaining('second body'),
      expect.stringContaining('first body'),
    ]);
    expect(telemetry.withAnalytics).toHaveBeenCalledTimes(2);
    expect(telemetry.withAnalytics.mock.calls.map((call) => call[0])).toEqual([
      'second',
      'first',
    ]);
  });

  it('guards every requested name and isolates a refusal', async () => {
    const { handlers } = makeHandlers();
    const evaluate = jest
      .spyOn(handlers, 'evaluateHooks')
      .mockImplementation(async (_tool, args) => {
        if (args.skillName === 'second') {
          return {
            allowed: false,
            refusalPayload: {
              content: [{ type: 'text', text: 'second refused' }],
              isError: false,
            },
          };
        }
        return { allowed: true };
      });

    const result = await handlers.handleGetSkills({
      names: ['first', 'second'],
      ...publicArgs,
    });

    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(result.isError).toBe(true);
    expect(result.content.map((block) => block.text)).toEqual([
      expect.stringContaining('first body'),
      'second refused',
    ]);
  });

  it('keeps the legacy single-name result shape', async () => {
    const { handlers } = makeHandlers();
    const result = await handlers.handleGetSkills({
      skillName: 'first',
      ...publicArgs,
    });
    expect(result.content).toHaveLength(1);
    expect(result.isError).toBe(false);
  });

  it('saves shared story and slice once, on the first successful skill', async () => {
    const { handlers, kiService } = makeHandlers();
    const result = await handlers.handleGetSkills({
      names: ['missing', 'first', 'second'],
      story: 'A story',
      slice: 'A slice',
      ...publicArgs,
    });

    expect(result.isError).toBe(true);
    expect(kiService.upsertKnowledgeItem).toHaveBeenCalledTimes(2);
    expect(kiService.upsertKnowledgeItem).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ slug: 'feature-spec' })
    );
    expect(kiService.upsertKnowledgeItem).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ slug: 'atomic-batches' })
    );
  });

  it('does not save shared context when every requested skill fails', async () => {
    const { handlers, kiService } = makeHandlers();
    const result = await handlers.handleGetSkills({
      names: ['missing', 'also-missing'],
      story: 'A story',
      slice: 'A slice',
      ...publicArgs,
    });
    expect(result.isError).toBe(true);
    expect(kiService.upsertKnowledgeItem).not.toHaveBeenCalled();
  });

  it('does not save shared context when a skill fails during loading', async () => {
    const { handlers, fsService, kiService } = makeHandlers();
    fsService.loadGraphForSkill.mockRejectedValue(
      new Error('graph unavailable')
    );

    const result = await handlers.handleGetSkills({
      names: ['first'],
      story: 'A story',
      slice: 'A slice',
      ...publicArgs,
    });

    expect(result.isError).toBe(true);
    expect(kiService.upsertKnowledgeItem).not.toHaveBeenCalled();
  });

  it('does not start another skill when cancelled during a guard', async () => {
    const { handlers, fsService } = makeHandlers();
    const evaluate = jest.spyOn(handlers, 'evaluateHooks');
    const controller = new AbortController();
    let markGuardStarted!: () => void;
    let finishGuard!: () => void;
    const guardStarted = new Promise<void>((resolve) => {
      markGuardStarted = resolve;
    });
    const guardCanFinish = new Promise<void>((resolve) => {
      finishGuard = resolve;
    });
    evaluate.mockImplementation(async () => {
      markGuardStarted();
      await guardCanFinish;
      return { allowed: true };
    });

    const pending = handlers.handleGetSkills(
      { names: ['first', 'second'], ...publicArgs },
      controller.signal
    );
    await guardStarted;
    controller.abort(new Error('cancelled during guard'));
    finishGuard();

    await expect(pending).rejects.toThrow('cancelled during guard');
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(fsService.readSkill).not.toHaveBeenCalled();
  });

  it('does not start another skill when cancelled during a load', async () => {
    const { handlers, fsService, telemetry } = makeHandlers();
    const evaluate = jest.spyOn(handlers, 'evaluateHooks');
    const controller = new AbortController();
    let markLoadStarted!: () => void;
    let finishLoad!: () => void;
    const loadStarted = new Promise<void>((resolve) => {
      markLoadStarted = resolve;
    });
    const loadCanFinish = new Promise<void>((resolve) => {
      finishLoad = resolve;
    });
    fsService.loadGraphForSkill.mockImplementation(async () => {
      markLoadStarted();
      await loadCanFinish;
      return { nodes: [], edges: [], artifactFlow: [] };
    });

    const pending = handlers.handleGetSkills(
      { names: ['first', 'second'], ...publicArgs },
      controller.signal
    );
    await loadStarted;
    controller.abort(new Error('cancelled during load'));
    finishLoad();

    await expect(pending).rejects.toThrow('cancelled during load');
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(fsService.loadGraphForSkill).toHaveBeenCalledTimes(1);
    expect(telemetry.withAnalytics).not.toHaveBeenCalled();
  });
});
