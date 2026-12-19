import { DbStateStore } from '../db-state-store';
import { prisma } from '../../../prisma';
import { ReflexionStateV2 } from '../schema';

jest.mock('../../../prisma', () => ({
  prisma: {
    reflexionRun: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

describe('DbStateStore', () => {
  const store = new DbStateStore();

  const dummyState: ReflexionStateV2 = {
    version: 2,
    runId: 'run-db-123',
    brief: 'DB brief',
    phase: 'AWAITING_ANSWERS',
    plan: '## DB Plan',
    critiques: [
      {
        gstackDiagnosis: 9,
        atomicBatches: 9,
        productionEthos: 9,
        modernWeb: 9,
        score: 9,
        passed: true,
        actionableFix: '',
      },
    ],
    revision: 1,
    params: {
      passThreshold: 8,
      maxRevisions: 3,
      maxStructuralRepairs: 1,
    },
    usage: {
      totalTokens: 100,
      costUsd: 0.1,
      perPhase: [],
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('loads and parses state from DB', async () => {
    (prisma.reflexionRun.findUnique as jest.Mock).mockResolvedValue({
      id: 'run-db-123',
      stateJson: dummyState,
    });

    const loaded = await store.load('run-db-123');
    expect(loaded).toBeDefined();
    expect(loaded?.runId).toBe('run-db-123');
    expect(prisma.reflexionRun.findUnique).toHaveBeenCalledWith({
      where: { id: 'run-db-123' },
    });
  });

  it('returns null if stateJson is missing or invalid', async () => {
    (prisma.reflexionRun.findUnique as jest.Mock).mockResolvedValue({
      id: 'run-db-123',
      stateJson: { bad: 'data' },
    });

    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const loaded = await store.load('run-db-123');
    expect(loaded).toBeNull();
    spy.mockRestore();
  });

  it('saves state using create when version is undefined', async () => {
    await store.save(dummyState);
    expect(prisma.reflexionRun.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'AWAITING_INTERVIEW',
          latestScore: 9,
          revision: 1,
          version: 0,
          costUsd: 0.1,
        }),
      })
    );
  });

  it('saves a loaded run with updateMany at the version it read, and throws on a stale version', async () => {
    const resumeStore = new DbStateStore();
    (prisma.reflexionRun.findUnique as jest.Mock).mockResolvedValue({
      id: 'run-db-123',
      stateJson: dummyState,
      version: 1,
    });
    (prisma.reflexionRun.updateMany as jest.Mock).mockResolvedValue({
      count: 1,
    });

    await resumeStore.load('run-db-123');
    await resumeStore.save(dummyState);

    expect(prisma.reflexionRun.create).not.toHaveBeenCalled();
    expect(prisma.reflexionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-db-123', version: 1 },
        data: expect.objectContaining({
          version: 2,
        }),
      })
    );

    // Now test concurrent modification (count = 0)
    (prisma.reflexionRun.updateMany as jest.Mock).mockResolvedValue({
      count: 0,
    });
    await expect(resumeStore.save(dummyState)).rejects.toThrow(
      'ReflexionRun run-db-123 modified concurrently'
    );
  });

  it('creates a run once, then updates it, when every save passes a new state object', async () => {
    // The engine builds a fresh state object at each step.
    const runStore = new DbStateStore();
    (prisma.reflexionRun.updateMany as jest.Mock).mockResolvedValue({
      count: 1,
    });

    await runStore.save({ ...dummyState, runId: 'run-fresh' });
    await runStore.save({
      ...dummyState,
      runId: 'run-fresh',
      phase: 'CRITIQUING',
    });

    expect(prisma.reflexionRun.create).toHaveBeenCalledTimes(1);
    expect(prisma.reflexionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'run-fresh', version: 0 } })
    );
  });

  it('writes the owner and project on the row it creates', async () => {
    const ownedStore = new DbStateStore({
      userId: 'user-1',
      projectId: 'proj-1',
    });

    await ownedStore.save({ ...dummyState, runId: 'run-owned' });

    expect(prisma.reflexionRun.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: 'run-owned',
        userId: 'user-1',
        projectId: 'proj-1',
      }),
    });
  });
});
