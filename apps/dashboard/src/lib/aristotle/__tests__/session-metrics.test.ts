import {
  summarizeSessions,
  type SessionForMetrics,
  type TurnForMetrics,
} from '../session-metrics';

const user = (directAnswerRequest = false): TurnForMetrics => ({
  role: 'user',
  violations: [],
  directAnswerRequest,
});

const assistant = (violations: string[] = []): TurnForMetrics => ({
  role: 'assistant',
  violations,
  directAnswerRequest: false,
});

describe('summarizeSessions', () => {
  it('reports unknown rates, not zero, when nothing was recorded', () => {
    const metrics = summarizeSessions([]);

    expect(metrics.sessions).toBe(0);
    expect(metrics.resolvedRate).toBeNull();
    expect(metrics.compliantTurnRate).toBeNull();
    expect(metrics.medianUserTurns).toBeNull();
  });

  it('measures outcomes over rated sessions only', () => {
    const sessions: SessionForMetrics[] = [
      { outcome: 'discovered', turns: [user(), assistant()] },
      { outcome: 'told', turns: [user(), assistant()] },
      { outcome: 'unresolved', turns: [user(), assistant()] },
      { outcome: 'unresolved', turns: [user(), assistant()] },
      { outcome: null, turns: [user(), assistant()] },
    ];

    const metrics = summarizeSessions(sessions);

    expect(metrics.sessions).toBe(5);
    expect(metrics.ratedSessions).toBe(4);
    expect(metrics.resolvedRate).toBe(0.5);
    expect(metrics.discoveredRate).toBe(0.25);
  });

  it('ignores an outcome value it does not know', () => {
    const metrics = summarizeSessions([{ outcome: 'great', turns: [] }]);

    expect(metrics.ratedSessions).toBe(0);
  });

  it('counts rule violations per assistant turn', () => {
    const metrics = summarizeSessions([
      {
        outcome: null,
        turns: [
          user(),
          assistant(['too-many-questions']),
          user(),
          assistant(['too-many-questions', 'unverified-url']),
          user(),
          assistant(),
          user(),
          assistant(),
        ],
      },
    ]);

    expect(metrics.assistantTurns).toBe(4);
    expect(metrics.compliantTurnRate).toBe(0.5);
    expect(metrics.violationCounts).toEqual({
      'too-many-questions': 2,
      'unverified-url': 1,
    });
  });

  it('counts a session once however often the user asked for the answer', () => {
    const metrics = summarizeSessions([
      { outcome: null, turns: [user(true), assistant(), user(true), assistant()] },
      { outcome: null, turns: [user(), assistant()] },
    ]);

    expect(metrics.directAnswerSessionRate).toBe(0.5);
    expect(metrics.medianUserTurns).toBe(1.5);
  });
});
