import { loadAgenticHealth } from '../agentic-health-loader';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    analyticsEvent: { findMany: jest.fn() },
    reflexionRun: { findMany: jest.fn() },
  },
}));

const developer = { id: 'user-1', role: 'DEVELOPER' as const };
const scope = { userId: 'user-1', projectNames: ['gilly'] };

const eventWhere = () =>
  JSON.stringify((prisma.analyticsEvent.findMany as jest.Mock).mock.calls[0][0].where);
const runWhere = () => (prisma.reflexionRun.findMany as jest.Mock).mock.calls[0][0].where;

describe('loadAgenticHealth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.analyticsEvent.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.reflexionRun.findMany as jest.Mock).mockResolvedValue([]);
  });

  it('limits events and runs to the picked dates', async () => {
    const from = '2026-12-01T00:00:00.000Z';
    const to = '2026-12-05T23:59:59.999Z';

    await loadAgenticHealth({ from, to }, developer, scope);

    expect(eventWhere()).toContain(`"createdAt":{"gte":"${from}","lte":"${to}"}`);
    expect(runWhere().createdAt).toEqual({ gte: new Date(from), lte: new Date(to) });
  });

  it('limits events and runs to a timeframe preset when no dates are picked', async () => {
    const before = Date.now();

    await loadAgenticHealth({ timeframe: 'week' }, developer, scope);

    const start: Date = runWhere().createdAt.gte;
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    expect(before - start.getTime()).toBeGreaterThanOrEqual(sevenDays - 60_000);
    expect(before - start.getTime()).toBeLessThanOrEqual(sevenDays + 60 * 60 * 1000);
    expect(eventWhere()).toContain(`"createdAt":{"gte":"${start.toISOString()}"}`);
  });

  it('covers all time when neither dates nor a preset are picked', async () => {
    await loadAgenticHealth({}, developer, scope);

    expect(runWhere().createdAt).toBeUndefined();
    expect(eventWhere()).not.toContain('createdAt');
  });

  it('shows only the runs started in the picked project', async () => {
    await loadAgenticHealth({ projectId: 'gilly' }, developer, scope);

    expect(runWhere()).toMatchObject({ userId: 'user-1', project: { name: 'gilly' } });
  });

  it('does not filter runs by project under all projects', async () => {
    await loadAgenticHealth({ projectId: 'all' }, developer, scope);

    expect(runWhere().project).toBeUndefined();
  });
});
