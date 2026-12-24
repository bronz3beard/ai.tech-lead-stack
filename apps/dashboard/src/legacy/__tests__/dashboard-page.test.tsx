import DashboardPage from '../dashboard-page';
import { loadAgenticHealth } from '../agentic-health-loader';
import { getServerSession } from 'next-auth';
import { loadAiImpact } from '@/legacy/lib/ai-impact-loader';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/legacy/components/DashboardContent', () => ({ DashboardContent: () => null }));
jest.mock('@/legacy/lib/ai-impact-loader', () => ({ loadAiImpact: jest.fn() }));
jest.mock('@/lib/aristotle/metrics-loader', () => ({ loadAristotleMetrics: jest.fn() }));
jest.mock('@/legacy/lib/analytics-service', () => ({
  resolveAnalyticsScope: jest.fn().mockResolvedValue(null),
  TIMEFRAME_PRESETS: ['week'],
}));
jest.mock('@/legacy/lib/usage-aggregates', () => ({
  DEFAULT_SERIES_DAYS: 90,
  countUnstamped: jest.fn(),
  countUnverified: jest.fn(),
  getAdoptionSummary: jest.fn(),
  getOutsideGroups: jest.fn(),
  getSpendSummary: jest.fn(),
}));
jest.mock('@/legacy/lib/loop-aggregates', () => ({ getPhaseCosts: jest.fn(), getStepMetrics: jest.fn() }));
jest.mock('@/legacy/lib/skill-table', () => ({ getSkillTable: jest.fn() }));
jest.mock('../agentic-health-loader', () => ({ loadAgenticHealth: jest.fn() }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    project: { findMany: jest.fn() },
  },
}));

describe('DashboardPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({ user: { email: 'a@b.c' } });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      role: 'DEVELOPER',
      email: 'a@b.c',
    });
    (prisma.project.findMany as jest.Mock).mockResolvedValue([]);
  });

  it('gives Agentic Health the picked dates, as whole UTC days', async () => {
    await DashboardPage({
      searchParams: Promise.resolve({ from: '2026-12-01', to: '2026-12-05', project: 'gilly' }),
    });

    expect(loadAgenticHealth).toHaveBeenCalledWith(
      {
        projectId: 'gilly',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-05T23:59:59.999Z',
        timeframe: undefined,
      },
      expect.objectContaining({ id: 'user-1' }),
      null
    );
  });

  it('gives Agentic Health the timeframe preset', async () => {
    await DashboardPage({ searchParams: Promise.resolve({ limit: 'week' }) });

    expect(loadAgenticHealth).toHaveBeenCalledWith(
      expect.objectContaining({ from: undefined, to: undefined, timeframe: 'week' }),
      expect.anything(),
      null
    );
  });

  // Without the lab, sign-in asks GitHub for no repository access, so a private
  // repository would count as zero pull requests.
  it.each([
    ['on', 1],
    ['off', 0],
  ])('with LAB=%s loads the AI comparison %i time(s)', async (lab, times) => {
    process.env.LAB = lab;
    await DashboardPage({ searchParams: Promise.resolve({ project: 'gilly' }) });
    delete process.env.LAB;

    expect(loadAiImpact).toHaveBeenCalledTimes(times);
  });
});
