import { Prisma } from '@prisma/client';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { IN_A_PROJECT } from '../analytics-service';
import { getPhaseCosts, getStepMetrics, STEP_ROWS } from '../loop-aggregates';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { analyticsEvent: { groupBy: jest.fn(), findMany: jest.fn() } },
}));

const groupBy = prisma.analyticsEvent.groupBy as unknown as jest.Mock;
const findMany = prisma.analyticsEvent.findMany as unknown as jest.Mock;

describe('getStepMetrics', () => {
  it('reads every event in view that carries a step count, with only the columns it needs', async () => {
    findMany.mockResolvedValue([
      { id: '1', skillName: 'reflexion-loop', loopRunId: 'run-1', metadata: { totalSteps: 1, intentPhase: 'plan' } },
      { id: '2', skillName: 'reflexion-loop', loopRunId: 'run-1', metadata: { totalSteps: 2, intentPhase: 'plan' } },
      { id: '3', skillName: null, loopRunId: null, metadata: { totalSteps: 4 } },
    ]);

    const metrics = await getStepMetrics({ scope: null });

    expect(metrics).toEqual([
      { skillName: 'unnamed-trace', intentPhase: 'unspecified', totalExecutions: 1, averageSteps: 4, totalSteps: 4 },
      { skillName: 'reflexion-loop', intentPhase: 'plan', totalExecutions: 1, averageSteps: 2, totalSteps: 2 },
    ]);
    const query = findMany.mock.calls[0][0];
    expect(query.take).toBeUndefined();
    expect(query.select).toEqual({ id: true, skillName: true, loopRunId: true, metadata: true });
    // Newest first, then id: the same rows always pick the same event for a run.
    expect(query.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
    // Key present, JSON null included: the same rows as `metadata.totalSteps !== undefined`.
    // Only step rows: a skill load or tool call that carries totalSteps is not a step.
    expect(query.where.AND[1]).toBe(STEP_ROWS);
    expect(query.where.AND[2]).toEqual({ metadata: { path: ['totalSteps'], not: Prisma.DbNull } });
    // toEqual cannot tell Prisma's null markers apart; JsonNull would drop `totalSteps: null` rows.
    expect(query.where.AND[2].metadata.not).toBe(Prisma.DbNull);
  });
});

describe('STEP_ROWS', () => {
  it('is a loop run step, or an LLM call the dashboard made (a web chat analysis turn)', () => {
    expect(STEP_ROWS).toEqual({
      OR: [
        { loopRunId: { not: null }, kind: { in: ['llm_generation', 'loop_step'] } },
        { kind: 'llm_generation', origin: 'web' },
      ],
    });
  });
});

describe('getPhaseCosts', () => {
  beforeEach(() => groupBy.mockReset());

  it('sums billed cost and tokens per loop phase over every event in view, counting runs and failed critiques', async () => {
    groupBy
      .mockResolvedValueOnce([
        { loopPhase: 'generated', origin: 'web', _sum: { totalCost: 0.01, totalTokens: 100 } },
        { loopPhase: 'scored', origin: 'web', _sum: { totalCost: 0.05, totalTokens: 400 } },
        // An agent's reported counts: the phase and its runs count, its cost does not.
        { loopPhase: 'scored', origin: 'mcp', _sum: { totalCost: 500, totalTokens: 9_000_000 } },
        { loopPhase: 'adjudicated', origin: 'mcp', _sum: { totalCost: 7, totalTokens: 70 } },
        { loopPhase: '', origin: 'web', _sum: { totalCost: 9, totalTokens: 9 } },
      ])
      .mockResolvedValueOnce([
        { loopPhase: 'generated', loopRunId: 'run-1' },
        { loopPhase: 'scored', loopRunId: 'run-1' },
        { loopPhase: 'scored', loopRunId: 'run-2' },
        { loopPhase: 'adjudicated', loopRunId: 'run-3' },
      ])
      .mockResolvedValueOnce([{ loopPhase: 'scored', _count: { _all: 3 } }]);

    const phases = await getPhaseCosts({ scope: null, filter: { actor: 'agent' } });

    expect(phases).toEqual([
      { phase: 'scored', cost: 0.05, tokens: 400, totalRuns: 2, reworkLoops: 3 },
      { phase: 'generated', cost: 0.01, tokens: 100, totalRuns: 1, reworkLoops: 0 },
      { phase: 'adjudicated', cost: 0, tokens: 0, totalRuns: 1, reworkLoops: 0 },
    ]);
    const [sums, runs, rework] = groupBy.mock.calls.map(([query]) => query);
    expect(sums.take).toBeUndefined();
    expect(sums.by).toEqual(['loopPhase', 'origin']);
    expect(sums.where.AND[0].AND).toEqual(expect.arrayContaining([IN_A_PROJECT, { actorType: 'AGENT' }]));
    expect(sums.where.AND[1]).toEqual({ loopPhase: { not: null } });
    expect(runs.by).toEqual(['loopPhase', 'loopRunId']);
    expect(runs.where.AND[1]).toEqual({ loopPhase: { not: null }, loopRunId: { not: null } });
    expect(rework.where.AND[1]).toEqual({
      loopPhase: { not: null },
      loopRunId: { not: null },
      metadata: { path: ['passed'], equals: false },
    });
  });
});
