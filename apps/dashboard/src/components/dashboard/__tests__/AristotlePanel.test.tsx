/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import type { AristotleMetricsReport } from '@/lib/aristotle/metrics-loader';
import {
  summarizeByLocation,
  summarizeEditorInquiries,
  summarizeJudgeAgreement,
  summarizeSessions,
  type SessionForMetrics,
} from '@/lib/aristotle/session-metrics';
import { AristotlePanel } from '../AristotlePanel';

const session = (
  modelLocation: string,
  outcome: string | null,
  violations: string[] = []
): SessionForMetrics => ({
  outcome,
  turns: [
    { role: 'user', violations: [], directAnswerRequest: false },
    { role: 'assistant', violations, directAnswerRequest: false, modelLocation },
  ],
});

const reportOf = (
  sessions: SessionForMetrics[],
  overrides: Partial<AristotleMetricsReport> = {}
): AristotleMetricsReport => ({
  scope: 'all-users',
  capped: false,
  metrics: summarizeSessions(sessions),
  byLocation: summarizeByLocation(sessions),
  judge: summarizeJudgeAgreement(sessions),
  editor: summarizeEditorInquiries([]),
  editorSkillLoads: { local: 0, cloud: 0, unknown: 0 },
  ...overrides,
});

const rowFor = (label: string) => {
  const row = screen.getByText(label).closest('tr');
  if (!row) throw new Error(`No table row for "${label}"`);
  return within(row);
};

describe('AristotlePanel', () => {
  it('shows local and cloud sessions on separate rows', () => {
    render(
      <AristotlePanel
        report={reportOf([
          session('local', 'discovered'),
          session('local', 'unresolved'),
          session('cloud', 'told', ['too-many-questions']),
        ])}
      />
    );

    const local = rowFor('Web page · local model').getAllByRole('cell');
    const cloud = rowFor('Web page · cloud model').getAllByRole('cell');

    // Sessions, with a verdict, got to an answer, worked it out, checked, kept.
    expect(local.slice(1).map((cell) => cell.textContent)).toEqual([
      '2', '2', '50%', '50%', '2', '100%',
    ]);
    expect(cloud.slice(1).map((cell) => cell.textContent)).toEqual([
      '1', '1', '100%', '0%', '1', '0%',
    ]);
  });

  it('shows a dash, not 0%, where nothing has been recorded', () => {
    render(<AristotlePanel report={reportOf([])} />);

    const editors = rowFor('Editors · reported outcome').getAllByRole('cell');

    expect(editors[3]).toHaveTextContent('–');
    expect(screen.getByText('None recorded')).toBeInTheDocument();
    expect(screen.getByText(/No session audited yet/)).toBeInTheDocument();
  });

  it('shows how many web replies the page rewrote before sending', () => {
    const repaired: SessionForMetrics = {
      outcome: null,
      turns: [
        { role: 'assistant', violations: [], directAnswerRequest: false },
        {
          role: 'assistant',
          violations: [],
          directAnswerRequest: false,
          draftViolations: ['too-many-questions'],
          questionsCut: 1,
        },
      ],
    };

    render(<AristotlePanel report={reportOf([repaired])} />);

    expect(
      screen.getByText('1 of 2 · 1 had a question cut by code')
    ).toBeInTheDocument();
  });

  it('counts editor skill loads by where the model ran', () => {
    render(
      <AristotlePanel
        report={reportOf([], {
          editorSkillLoads: { local: 4, cloud: 9, unknown: 1 },
        })}
      />
    );

    expect(
      screen.getByText('9 cloud · 4 local · 1 model not named')
    ).toBeInTheDocument();
  });

  it('hides the row for sessions with no recorded model once there are none', () => {
    render(<AristotlePanel report={reportOf([session('cloud', null)])} />);

    expect(
      screen.queryByText('Web page · model not recorded')
    ).not.toBeInTheDocument();
  });

  it('says the Aristotle page has no project, so its spend is outside your projects', () => {
    render(<AristotlePanel report={reportOf([])} />);
    expect(
      screen.getByText(/The\s+Aristotle page has no project/)
    ).toHaveTextContent('counted only under Events outside your projects');
  });
});
