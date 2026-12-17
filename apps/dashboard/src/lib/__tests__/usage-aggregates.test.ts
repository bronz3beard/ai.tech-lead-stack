import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { OUTSIDE_PROJECTS } from '../analytics-service';
import { countUnverified, getOutsideGroups } from '../usage-aggregates';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { analyticsEvent: { groupBy: jest.fn(), count: jest.fn() } },
}));

const groupBy = prisma.analyticsEvent.groupBy as unknown as jest.Mock;
const count = prisma.analyticsEvent.count as unknown as jest.Mock;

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
