/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import PublicDashboard from '../home-page';
import { getServerSession } from 'next-auth';
import { countUnstamped, getAdoptionSummary } from '@/legacy/lib/usage-aggregates';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';

jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('@/legacy/lib/usage-aggregates', () => ({
  DEFAULT_SERIES_DAYS: 90,
  getAdoptionSummary: jest.fn(),
  countUnstamped: jest.fn(),
}));

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: {
      findMany: jest.fn(),
    },
  },
}));

jest.mock('@/components/ProjectSelect', () => ({
  ProjectSelect: ({ projects, selectedProjectId }: any) => (
    <div data-testid="project-select" data-selected={selectedProjectId}>
      {projects.map((p: any) => p.name).join(', ')}
    </div>
  ),
}));

jest.mock('@/components/ui/chart', () => ({
  BarChart: () => <div data-testid="bar-chart" />,
  LineChart: () => <div data-testid="line-chart" />,
}));

jest.mock('@/legacy/components/UsageFilterBar', () => ({
  UsageFilterBar: ({ values }: any) => <div data-testid="usage-filter-bar" data-values={JSON.stringify(values)} />,
}));

jest.mock('@/legacy/components/DashboardDisclaimer', () => ({
  DashboardDisclaimer: () => <div data-testid="disclaimer" />,
}));

describe('PublicDashboard Page Component', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getAdoptionSummary as jest.Mock).mockResolvedValue({
      skillsLoaded: 1142,
      llmCalls: 40,
      sessions: 12,
      projects: 3,
      people: 2,
      actorSplit: { human: 300, agent: 900, unknown: 0 },
      starterSplit: { user: 300, agent: 900, unverified: 0, unknown: 0 },
      topSkills: [],
      dailySkillLoads: [],
    });
    (countUnstamped as jest.Mock).mockResolvedValue(0);
    (prisma.project.findMany as jest.Mock).mockResolvedValue([]);
  });

  it('renders public dashboard in anonymous mode when getServerSession returns null', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    const ui = await PublicDashboard({
      searchParams: Promise.resolve({ projectId: 'all' }),
    });
    const { getByText, getAllByText } = render(ui);

    expect(getByText('Global Public Dashboard')).toBeInTheDocument();
    expect(getByText(/Adoption for:/)).toBeInTheDocument();
    expect(getAllByText('All Projects').length).toBeGreaterThanOrEqual(1);
    expect(getByText('Skills Loaded')).toBeInTheDocument();
    expect(getByText('1,142')).toBeInTheDocument();
    expect(getByText('Started by a Person')).toBeInTheDocument();
    expect(getByText('25%')).toBeInTheDocument(); // 300 by a person of 1,200
  });

  it('never counts unverified starts as a person’s, and says how many it left out', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    (getAdoptionSummary as jest.Mock).mockResolvedValue({
      skillsLoaded: 0, llmCalls: 0, sessions: 0, projects: 0, people: 0,
      actorSplit: { human: 0, agent: 0, unknown: 0 },
      starterSplit: { user: 0, agent: 0, unverified: 7, unknown: 40 },
      topSkills: [], dailySkillLoads: [],
    });

    const ui = await PublicDashboard({ searchParams: Promise.resolve({}) });
    const { getByText } = render(ui);

    expect(getByText('–')).toBeInTheDocument();
    expect(getByText(/7 unverified and 40 with no record of who started them left out/)).toBeInTheDocument();
  });

  it('says how many rows the server did not stamp, and counts none of them', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    (countUnstamped as jest.Mock).mockResolvedValue(2164);

    const ui = await PublicDashboard({ searchParams: Promise.resolve({}) });
    const { getByText } = render(ui);

    expect(countUnstamped).toHaveBeenCalledWith({ scope: null, projectName: undefined, filter: {} });
    expect(getByText(/Not counted: 2,164 older events/)).toBeInTheDocument();
  });

  it('never shows spend on the public page', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    const ui = await PublicDashboard({ searchParams: Promise.resolve({}) });
    const { container } = render(ui);

    expect(container.textContent).not.toMatch(/\$\d/);
  });

  it('ignores a project filter from an anonymous visitor and offers no project picker', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    const ui = await PublicDashboard({
      searchParams: Promise.resolve({ projectId: 'alpha-project' }),
    });
    const { queryByTestId } = render(ui);

    expect(getAdoptionSummary).toHaveBeenCalledWith({ scope: null, projectName: undefined, filter: {} });
    expect(queryByTestId('project-select')).toBeNull();
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });

  it('narrows to a project the signed-in user can access', async () => {
    (getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'user-1', role: 'DEVELOPER', email: 'dev@example.com' },
    });
    (prisma.project.findMany as jest.Mock).mockResolvedValue([{ name: 'alpha-project' }]);

    await PublicDashboard({ searchParams: Promise.resolve({ projectId: 'alpha-project' }) });

    expect(getAdoptionSummary).toHaveBeenCalledWith({ scope: null, projectName: 'alpha-project', filter: {} });
  });

  it('applies the drill-down filters from the URL, dropping invalid ones', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    const ui = await PublicDashboard({
      searchParams: Promise.resolve({ origin: 'mcp', startedBy: 'user', domain: 'not-a-domain' }),
    });
    const { getByTestId } = render(ui);

    const filter = { origin: 'mcp', startedBy: 'user' };
    expect(getAdoptionSummary).toHaveBeenCalledWith({ scope: null, projectName: undefined, filter });
    expect(getByTestId('usage-filter-bar')).toHaveAttribute('data-values', JSON.stringify(filter));
  });

  it('shows an error, never zeros, when the summary query fails (#255)', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    (getAdoptionSummary as jest.Mock).mockRejectedValue(Object.assign(new Error('db down'), { code: 'P2022' }));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    const ui = await PublicDashboard({ searchParams: Promise.resolve({}) });
    const { getByRole, queryByText } = render(ui);

    expect(getByRole('alert')).toHaveTextContent('The totals and charts could not be loaded (database error P2022).');
    expect(queryByText('Skills Loaded')).toBeNull();
    expect(queryByText('0')).toBeNull();
  });

  it('shows an error when the viewer’s projects cannot be loaded, and still shows the totals', async () => {
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'user-1', role: 'DEVELOPER' } });
    (prisma.project.findMany as jest.Mock).mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    const ui = await PublicDashboard({ searchParams: Promise.resolve({}) });
    const { getByRole, getByText } = render(ui);

    expect(getByRole('alert')).toHaveTextContent('Your projects could not be loaded.');
    expect(getByText('1,142')).toBeInTheDocument();
  });

  it('renders public dashboard when user is authenticated with a session', async () => {
    (getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'user-1', role: 'ADMIN', email: 'admin@example.com' },
    });
    (prisma.project.findMany as jest.Mock).mockResolvedValue([
      { name: 'alpha-project', settings: null },
    ]);

    const ui = await PublicDashboard({
      searchParams: Promise.resolve({ projectId: 'all' }),
    });
    const { getByText } = render(ui);

    expect(getByText('Global Public Dashboard')).toBeInTheDocument();
    expect(getByText('All Projects, Alpha project')).toBeInTheDocument();
  });

  it('renders resiliently without throwing when getServerSession rejects (missing NEXTAUTH_SECRET)', async () => {
    (getServerSession as jest.Mock).mockRejectedValue(
      new Error('MissingSecret: Please define a secret in production.')
    );

    const ui = await PublicDashboard({
      searchParams: Promise.resolve({ projectId: 'all' }),
    });
    const { getByText, getAllByText } = render(ui);

    expect(getByText('Global Public Dashboard')).toBeInTheDocument();
    expect(getAllByText('All Projects').length).toBeGreaterThanOrEqual(1);
  });

  it('handles empty db projects gracefully without crashing on undefined project name', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    (prisma.project.findMany as jest.Mock).mockResolvedValue([]);

    const ui = await PublicDashboard({
      searchParams: Promise.resolve({ projectId: 'non-existent' }),
    });
    const { getByText, getAllByText } = render(ui);

    expect(getByText('Global Public Dashboard')).toBeInTheDocument();
    // Default fallback project name is All Projects
    expect(getAllByText('All Projects').length).toBeGreaterThanOrEqual(1);
  });

  it('handles undefined searchParams gracefully without throwing', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    const ui = await PublicDashboard({
      searchParams: undefined as any,
    });
    const { getByText } = render(ui);

    expect(getByText('Global Public Dashboard')).toBeInTheDocument();
  });
});
