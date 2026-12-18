import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { BILLED_LLM_CALLS, OUTSIDE_PROJECTS, REPORTED_LLM_CALLS, SERVER_STAMPED, UNSTAMPED } from '../analytics-service';
import {
  countUnstamped,
  countUnverified,
  getAdoptionSummary,
  getOutsideGroups,
  getSpendSummary,
  topSkillLoads,
} from '../usage-aggregates';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    analyticsEvent: { groupBy: jest.fn(), count: jest.fn(), findMany: jest.fn(), aggregate: jest.fn() },
    user: { findMany: jest.fn() },
  },
}));

const groupBy = prisma.analyticsEvent.groupBy as unknown as jest.Mock;
const count = prisma.analyticsEvent.count as unknown as jest.Mock;
const findMany = prisma.analyticsEvent.findMany as unknown as jest.Mock;
const aggregate = prisma.analyticsEvent.aggregate as unknown as jest.Mock;

describe('getAdoptionSummary series', () => {
  it('counts skill loads and LLM calls per day from every row in the window, not a loaded sample', async () => {
    groupBy.mockResolvedValue([]);
    findMany.mockResolvedValue([
      { createdAt: new Date('2026-12-01T09:00:00Z'), kind: 'skill_invocation' },
      { createdAt: new Date('2026-12-01T10:00:00Z'), kind: 'llm_generation' },
      { createdAt: new Date('2026-12-02T10:00:00Z'), kind: 'llm_generation' },
    ]);

    const summary = await getAdoptionSummary({ scope: null });

    const query = findMany.mock.calls[0][0];
    expect(query.take).toBeUndefined();
    expect(query.where.AND[1]).toEqual({ kind: { in: ['skill_invocation', 'llm_generation'] } });
    expect(summary.dailySkillLoads).toEqual([{ name: '2026-12-01', total: 1 }]);
    expect(summary.starterSplit).toEqual({ user: 0, agent: 0, unverified: 0, unknown: 0 });
    expect(summary.dailyActivity).toEqual([
      { name: '2026-12-01', total: 2 },
      { name: '2026-12-02', total: 1 },
    ]);
  });
});

describe('getAdoptionSummary starterSplit', () => {
  it('splits skill loads by who started them, from the server-stamped invokedBy', async () => {
    groupBy.mockReset().mockResolvedValue([]);
    findMany.mockResolvedValue([]);
    groupBy.mockImplementation(async (q: { by: string[] }) =>
      q.by[0] === 'invokedBy'
        ? [
            { invokedBy: 'user', _count: { _all: 2 } },
            { invokedBy: null, _count: { _all: 5 } },
          ]
        : []
    );

    const summary = await getAdoptionSummary({ scope: null });

    const query = groupBy.mock.calls.find(([q]) => q.by[0] === 'invokedBy')[0];
    expect(query.where.AND[1]).toEqual({ kind: 'skill_invocation' });
    expect(summary.starterSplit).toEqual({ user: 2, agent: 0, unverified: 0, unknown: 5 });
  });
});

describe('countUnverified', () => {
  it('counts unverified runs within the view and its filters, so a filter to your own runs gives none', async () => {
    count.mockResolvedValue(4);
    await expect(countUnverified({ scope: null, filter: { startedBy: 'user' } })).resolves.toBe(4);
    const [viewWhere, unverified] = count.mock.calls[0][0].where.AND;
    expect(unverified).toEqual({ invokedBy: 'unverified' });
    expect(viewWhere.AND).toContainEqual({ invokedBy: 'user' });
  });
});

describe('countUnstamped', () => {
  it('counts only the rows the server did not stamp, within the same view', async () => {
    count.mockResolvedValue(2164);
    await expect(countUnstamped({ scope: { userId: 'u1', projectNames: [] } })).resolves.toBe(2164);
    const { AND } = count.mock.calls.at(-1)[0].where;
    expect(AND).toContainEqual(UNSTAMPED);
    expect(AND).not.toContainEqual(SERVER_STAMPED);
    expect(AND).toContainEqual({ OR: [{ userId: 'u1' }] });
  });
});

describe('getOutsideGroups', () => {
  beforeEach(() => groupBy.mockReset());

  it('groups only events with no project, by claimed project, origin and domain, most events first', async () => {
    groupBy.mockResolvedValue([
      { claimedProjectName: null, origin: 'web', domain: 'shared', _count: { _all: 2 }, _sum: { totalCost: 0.5 } },
      // An agent's reported cost is not counted, here as on the Spend card.
      { claimedProjectName: 'not-mine', origin: 'mcp', domain: 'eng', _count: { _all: 9 }, _sum: { totalCost: 40 } },
    ]);

    const groups = await getOutsideGroups({ scope: { userId: 'u1', projectNames: [] }, filter: { origin: 'mcp' } });

    const query = groupBy.mock.calls[0][0];
    expect(query.by).toEqual(['claimedProjectName', 'origin', 'domain']);
    expect(query.where.AND).toEqual(
      expect.arrayContaining([OUTSIDE_PROJECTS, { OR: [{ userId: 'u1' }] }, { origin: 'mcp' }])
    );
    expect(groups).toEqual([
      { claimedProjectName: 'not-mine', origin: 'mcp', domain: 'eng', events: 9, costUsd: 0 },
      { claimedProjectName: null, origin: 'web', domain: 'shared', events: 2, costUsd: 0.5 },
    ]);
  });
});

describe('topSkillLoads', () => {
  it('folds a legacy `skill:` name into the bare name, as the skill table does, before taking the top 10', () => {
    const groups = [
      { skillName: 'plan', count: 3 },
      { skillName: 'skill:plan', count: 2 },
      { skillName: 'ask', count: 4 },
      { skillName: 'unknown', count: 50 },
      ...Array.from({ length: 12 }, (_, i) => ({ skillName: `s${i}`, count: 1 })),
    ];

    const top = topSkillLoads(groups);

    expect(top.slice(0, 2)).toEqual([
      { name: 'plan', total: 5 },
      { name: 'ask', total: 4 },
    ]);
    expect(top).toHaveLength(10);
    expect(top.map((p) => p.name)).not.toContain('unknown');
  });
});

describe('getSpendSummary', () => {
  const sum = (over: Record<string, number | null>) => ({
    _count: { _all: over.count ?? 0 },
    _sum: { totalCost: null, promptTokens: null, completionTokens: null, cacheReadTokens: null, ...over },
  });

  beforeEach(() => {
    aggregate.mockReset();
    groupBy.mockReset().mockResolvedValue([]);
    findMany.mockReset().mockResolvedValue([]);
    (prisma.user.findMany as unknown as jest.Mock).mockResolvedValue([]);
  });

  it('counts only the calls the dashboard priced, shows agent-reported calls apart, and divides spend over the same rows as sessions', async () => {
    // A query is the view AND one set of rows ({ AND: [view, rows] }), or that AND one more condition.
    aggregate.mockImplementation(async (q: { where: { AND: [unknown, Record<string, unknown>] } }) => {
      const [, rows] = q.where.AND;
      if (rows === REPORTED_LLM_CALLS) return sum({ count: 7, totalCost: 900, promptTokens: 9_000_000, completionTokens: 1 });
      if (rows.sessionId) return sum({ count: 3, totalCost: 0.3 });
      if (rows.costIsEstimate) return sum({ totalCost: 0.1 });
      if (rows.cacheReadTokens) return sum({ count: 0 });
      return sum({ count: 4, totalCost: 0.5, promptTokens: 1000, completionTokens: 200 });
    });
    groupBy.mockImplementation(async (q: { by: string[] }) =>
      q.by[0] === 'sessionId' ? [{ sessionId: 'chat-1' }, { sessionId: 'chat-2' }] : []
    );
    count.mockResolvedValue(0);

    const spend = await getSpendSummary({ scope: null });

    expect(spend.totalCostUsd).toBe(0.5);
    expect(spend.llmCalls).toBe(4);
    expect(spend.sessions).toBe(2);
    expect(spend.sessionCostUsd).toBe(0.3);
    expect(spend.sessionlessCalls).toBe(1);
    expect(spend.reportedByAgents).toEqual({ calls: 7, costUsd: 900, promptTokens: 9_000_000, completionTokens: 1 });

    // Every spend figure reads the billed calls, the weekly series too; only one query reads the reported ones.
    const reads = (where: { AND: unknown[] }, rows: unknown): boolean =>
      where.AND[1] === rows || (where.AND[0] as { AND?: unknown[] }).AND?.[1] === rows;
    const queries = [...aggregate.mock.calls, ...groupBy.mock.calls, ...findMany.mock.calls].map(([q]) => q.where);
    expect(queries.filter((w) => reads(w, REPORTED_LLM_CALLS))).toHaveLength(1);
    expect(queries.filter((w) => !reads(w, REPORTED_LLM_CALLS)).every((w) => reads(w, BILLED_LLM_CALLS))).toBe(true);
  });
});
