/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import type { MetricsResponse, SessionSummary } from '../AristotleClient';
import AristotleSidebar from '../AristotleSidebar';

const SESSIONS: SessionSummary[] = [
  { id: 's1', title: 'Stale search results', outcome: null, updatedAt: '2026-12-03' },
  { id: 's2', title: 'Slow dedupe', outcome: 'discovered', updatedAt: '2026-12-02' },
];

const metricsWith = (
  overrides: Partial<MetricsResponse['metrics']>
): MetricsResponse => ({
  scope: 'own',
  capped: false,
  metrics: {
    sessions: 2,
    ratedSessions: 0,
    outcomeCounts: { discovered: 0, told: 0, unresolved: 0 },
    resolvedRate: null,
    discoveredRate: null,
    assistantTurns: 0,
    compliantTurnRate: null,
    violationCounts: {},
    directAnswerSessionRate: null,
    medianUserTurns: null,
    ...overrides,
  },
});

const renderSidebar = (
  props: Partial<React.ComponentProps<typeof AristotleSidebar>> = {}
) => {
  const onSelect = jest.fn();
  render(
    <AristotleSidebar
      sessions={SESSIONS}
      activeSessionId="s1"
      metrics={metricsWith({})}
      loadError={null}
      onSelect={onSelect}
      {...props}
    />
  );
  return { onSelect };
};

describe('AristotleSidebar', () => {
  it('opens a session when its title is clicked', () => {
    const { onSelect } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Slow dedupe' }));

    expect(onSelect).toHaveBeenCalledWith('s2');
  });

  it('starts a new inquiry from the button', () => {
    const { onSelect } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: /new inquiry/i }));

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it('marks the open session as current', () => {
    renderSidebar();

    expect(
      screen.getByRole('button', { name: 'Stale search results' })
    ).toHaveAttribute('aria-current', 'true');
  });

  it('shows a dash, not 0%, for a rate with no data behind it', () => {
    renderSidebar();

    expect(screen.getByText('Got to an answer').nextSibling).toHaveTextContent('–');
  });

  it('shows rates as whole percentages and names the scope', () => {
    renderSidebar({
      metrics: {
        ...metricsWith({ resolvedRate: 0.5, compliantTurnRate: 0.916 }),
        scope: 'all-users',
      },
    });

    expect(screen.getByText('Got to an answer').nextSibling).toHaveTextContent('50%');
    expect(
      screen.getByText('Replies that kept the rules').nextSibling
    ).toHaveTextContent('92%');
    expect(screen.getByText(/all users/)).toBeInTheDocument();
  });

  it('shows the load error instead of an empty-list message', () => {
    renderSidebar({ sessions: [], loadError: 'Could not load your sessions.' });

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load your sessions.');
    expect(screen.queryByText('No inquiries yet.')).not.toBeInTheDocument();
  });
});
