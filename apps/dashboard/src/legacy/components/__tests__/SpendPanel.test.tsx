/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { SpendSummary } from '@/legacy/lib/usage-aggregates';
import { SpendPanel } from '../SpendPanel';

jest.mock('@/components/ui/chart', () => ({ LineChart: () => <div data-testid="line-chart" /> }));

const spend: SpendSummary = {
  llmCalls: 4,
  failedCalls: 0,
  totalCostUsd: 5,
  estimatedCostUsd: 0,
  promptTokens: 1000,
  completionTokens: 200,
  cacheReadTokens: 0,
  cacheReportingCalls: 0,
  cacheHitRate: null,
  sessions: 2,
  sessionCostUsd: 3,
  sessionlessCalls: 1,
  reportedByAgents: { calls: 7, costUsd: 900, promptTokens: 9_000_000, completionTokens: 1 },
  byProvider: [],
  byProject: [],
  byPerson: [],
  weekly: [],
};

describe('SpendPanel', () => {
  it('says which calls it counts and shows the agent-reported calls apart, never in Total Spend', () => {
    render(<SpendPanel spend={spend} scopeLabel="All time" />);

    expect(screen.getByText(/Counts only the LLM calls this dashboard made and priced/)).toBeInTheDocument();
    expect(screen.getByText(/Reported by agents, not verified: 7 LLM calls/)).toBeInTheDocument();
    expect(screen.getByText(/\$900\.00/)).toBeInTheDocument();
    expect(screen.getByText('$5.00')).toBeInTheDocument();
  });

  it('divides the spend of calls with a session by those sessions, and says how many calls it left out', () => {
    render(<SpendPanel spend={spend} scopeLabel="All time" />);

    expect(screen.getByText('$1.50')).toBeInTheDocument(); // $3 ÷ 2, not $5 ÷ 2
    expect(screen.getByText(/1 calls with no session left out/)).toBeInTheDocument();
  });
});
