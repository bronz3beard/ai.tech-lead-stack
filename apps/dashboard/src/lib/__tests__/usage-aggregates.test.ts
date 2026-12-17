import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { OUTSIDE_PROJECTS } from '../analytics-service';
import { countUnverified, getAdoptionSummary, getOutsideGroups } from '../usage-aggregates';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { analyticsEvent: { groupBy: jest.fn(), count: jest.fn(), findMany: jest.fn() } },
}));

const groupBy = prisma.analyticsEvent.groupBy as unknown as jest.Mock;
const count = prisma.analyticsEvent.count as unknown as jest.Mock;
const findMany = prisma.analyticsEvent.findMany as unknown as jest.Mock;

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
    expect(summary.dailyActivity).toEqual([
      { name: '2026-12-01', total: 2 },
      { name: '2026-12-02', total: 1 },
    ]);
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

describe('getOutsideGroups', () => {
  beforeEach(() => groupBy.mockReset());

  it('groups only events with no project, by claimed project, origin and domain, most events first', async () => {
    groupBy.mockResolvedValue([
      { claimedProjectName: null, origin: 'web', domain: 'shared', _count: { _all: 2 }, _sum: { totalCost: 0.5 } },
      { claimedProjectName: 'not-mine', origin: 'mcp', domain: 'eng', _count: { _all: 9 }, _sum: { totalCost: null } },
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
