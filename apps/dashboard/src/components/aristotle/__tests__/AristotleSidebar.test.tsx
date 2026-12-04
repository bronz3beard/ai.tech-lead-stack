/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  summarizeByLocation,
  summarizeEditorInquiries,
  summarizeJudgeAgreement,
  summarizeSessions,
} from '@/lib/aristotle/session-metrics';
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
  metrics: { ...summarizeSessions([]), sessions: 2, ...overrides },
  byLocation: summarizeByLocation([]),
  judge: summarizeJudgeAgreement([]),
  editor: summarizeEditorInquiries([]),
  editorSkillLoads: { local: 0, cloud: 0, unknown: 0 },
});

const renderSidebar = (
  props: Partial<React.ComponentProps<typeof AristotleSidebar>> = {}
) => {
  const onSelect = jest.fn();
  const onDelete = jest.fn();
  const onClose = jest.fn();
  render(
    <AristotleSidebar
      sessions={SESSIONS}
      activeSessionId="s1"
      metrics={metricsWith({})}
      loadError={null}
      isOpen
      deletingId={null}
      onSelect={onSelect}
      onDelete={onDelete}
      onClose={onClose}
      {...props}
    />
  );
  return { onSelect, onDelete, onClose };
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

  describe('deleting an inquiry', () => {
    afterEach(() => jest.restoreAllMocks());

    it('deletes after the user confirms', () => {
      jest.spyOn(window, 'confirm').mockReturnValue(true);
      const { onDelete } = renderSidebar();

      fireEvent.click(
        screen.getByRole('button', { name: 'Delete inquiry: Slow dedupe' })
      );

      expect(onDelete).toHaveBeenCalledWith('s2');
    });

    it('deletes nothing when the user cancels', () => {
      jest.spyOn(window, 'confirm').mockReturnValue(false);
      const { onDelete } = renderSidebar();

      fireEvent.click(
        screen.getByRole('button', { name: 'Delete inquiry: Slow dedupe' })
      );

      expect(onDelete).not.toHaveBeenCalled();
    });

    it('disables every delete button while one delete is in flight', () => {
      renderSidebar({ deletingId: 's1' });

      expect(
        screen.getByRole('button', { name: 'Delete inquiry: Slow dedupe' })
      ).toBeDisabled();
    });
  });

  it('closes the small-screen drawer from its close button and on Escape', () => {
    const { onClose } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Close inquiries' }));
    fireEvent.keyDown(screen.getByRole('navigation'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('shows how many sessions ran on a local and on a cloud model', () => {
    const local = {
      outcome: null,
      turns: [
        {
          role: 'assistant',
          violations: [],
          directAnswerRequest: false,
          modelLocation: 'local',
        },
      ],
    };
    renderSidebar({
      metrics: {
        ...metricsWith({}),
        byLocation: summarizeByLocation([local, local]),
      },
    });

    expect(screen.getByText('On a local model').nextSibling).toHaveTextContent('2');
    expect(screen.getByText('On a cloud model').nextSibling).toHaveTextContent('0');
  });
});
