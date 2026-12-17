/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { DashboardContent } from '../DashboardContent';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/components/ui/chart', () => ({
  BarChart: () => <div data-testid="bar-chart" />,
  LineChart: () => <div data-testid="line-chart" />,
}));
jest.mock('../AgenticHealthSection', () => ({ AgenticHealthSection: () => <div data-testid="health" /> }));
jest.mock('../SpendPanel', () => ({ SpendPanel: () => <div data-testid="spend" /> }));

const ok = <T,>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });

const props: ComponentProps<typeof DashboardContent> = {
  projects: [],
  titlePrefix: 'Global Telemetry',
  agenticHealth: ok({} as never),
  adoption: ok({
    skillsLoaded: 1142,
    llmCalls: 40,
    sessions: 12,
    projects: 3,
    people: 2,
    actorSplit: { human: 0, agent: 1142, unknown: 0 },
    starterSplit: { user: 100, agent: 300, unverified: 5, unknown: 737 },
    topSkills: [],
    dailySkillLoads: [],
    dailyActivity: [],
  }),
  skillRows: ok([]),
  phaseCosts: ok([]),
  stepMetrics: ok([]),
  spend: ok({} as never),
  period: 'All time',
  seriesPeriod: 'Last 90 days',
  usageFilter: {},
  usageFilterOptions: { actor: [], origin: [], startedBy: [], domain: [] },
  outside: false,
  outsideGroups: ok([]),
  unverifiedRuns: ok(0),
  unstampedRows: ok(2164),
};

describe('DashboardContent', () => {
  it('heads with the share started by a person, leaving unverified and unrecorded starts out', () => {
    render(<DashboardContent {...props} />);
    expect(screen.getByText('Started by a Person')).toBeInTheDocument();
    expect(screen.getByText('25.0%')).toBeInTheDocument(); // 100 of 400
    expect(screen.getByText(/5 unverified and 737 with no record of who started them left out/)).toBeInTheDocument();
    expect(screen.queryByText('Run by an Agent')).toBeNull();
  });

  it('says how many rows no card counts', () => {
    render(<DashboardContent {...props} />);
    expect(screen.getByText(/Not counted: 2,164 older events/)).toBeInTheDocument();
  });

  it('shows a failed card as an error in its place and keeps the rest (#255)', () => {
    render(<DashboardContent {...props} spend={failed('Spend could not be loaded (database error P2022).')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Spend could not be loaded (database error P2022).');
    expect(screen.queryByTestId('spend')).toBeNull();
    expect(screen.getByText('1,142')).toBeInTheDocument();
  });

  it('shows no tiles, not zeros, when the totals fail', () => {
    render(<DashboardContent {...props} adoption={failed('The totals and charts could not be loaded.')} />);
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    expect(screen.queryByText('Skills Loaded')).toBeNull();
    expect(screen.queryByTestId('bar-chart')).toBeNull();
  });
});
