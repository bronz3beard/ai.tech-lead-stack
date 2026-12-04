import {
  sessionLocation,
  summarizeByLocation,
  summarizeEditorInquiries,
  summarizeJudgeAgreement,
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

  it('counts replies that were rewritten or cut before they were sent', () => {
    const metrics = summarizeSessions([
      {
        outcome: null,
        turns: [
          user(),
          assistant(),
          user(),
          { ...assistant(), draftViolations: ['unverified-url'] },
          user(),
          {
            ...assistant(),
            draftViolations: ['too-many-questions'],
            questionsCut: 2,
          },
        ],
      },
    ]);

    // What was sent broke no rule; two first drafts did.
    expect(metrics.compliantTurnRate).toBe(1);
    expect(metrics.rewrittenTurns).toBe(2);
    expect(metrics.cutTurns).toBe(1);
  });
});

const assistantAt = (modelLocation: string | null): TurnForMetrics => ({
  ...assistant(),
  modelLocation,
});

describe('summarizeByLocation', () => {
  it('puts each session under the place its newest reply ran', () => {
    const byLocation = summarizeByLocation([
      { outcome: 'discovered', turns: [user(), assistantAt('local')] },
      { outcome: 'told', turns: [user(), assistantAt('cloud')] },
      { outcome: null, turns: [user(), assistantAt('cloud'), user(), assistantAt('local')] },
    ]);

    expect(byLocation.local.sessions).toBe(2);
    expect(byLocation.cloud.sessions).toBe(1);
    expect(byLocation.local.discoveredRate).toBe(1);
    expect(byLocation.cloud.discoveredRate).toBe(0);
  });

  it('files sessions stored before the location was recorded as unknown', () => {
    const session: SessionForMetrics = {
      outcome: null,
      turns: [user(), assistantAt(null)],
    };

    expect(sessionLocation(session)).toBe('unknown');
    expect(summarizeByLocation([session]).unknown.sessions).toBe(1);
  });
});

describe('summarizeJudgeAgreement', () => {
  it('compares only sessions that have both verdicts', () => {
    const agreement = summarizeJudgeAgreement([
      { outcome: 'discovered', judgedOutcome: 'discovered', turns: [] },
      { outcome: 'discovered', judgedOutcome: 'told', turns: [] },
      { outcome: 'told', judgedOutcome: null, turns: [] },
      { outcome: null, judgedOutcome: 'told', turns: [] },
    ]);

    expect(agreement).toEqual({ audited: 2, agreed: 1, agreementRate: 0.5 });
  });

  it('reports an unknown rate before any session was audited', () => {
    expect(summarizeJudgeAgreement([]).agreementRate).toBeNull();
  });
});

describe('summarizeEditorInquiries', () => {
  const record = (overrides: Record<string, unknown> = {}) => ({
    aristotle: {
      surface: 'editor',
      outcome: 'discovered',
      rulesChecked: true,
      userTurns: 2,
      assistantTurns: 2,
      compliantTurns: 2,
      violationCounts: {},
      directAnswerRequest: false,
      highestRung: 1,
      ...overrides,
    },
  });

  it('adds up verdicts, rule checks and where the model ran', () => {
    const metrics = summarizeEditorInquiries([
      { provider: 'local', metadata: record() },
      {
        provider: 'anthropic',
        metadata: record({
          outcome: 'unresolved',
          compliantTurns: 1,
          violationCounts: { 'too-many-questions': 1 },
        }),
      },
    ]);

    expect(metrics.sessions).toBe(2);
    expect(metrics.sessionsByLocation).toEqual({ local: 1, cloud: 1, unknown: 0 });
    expect(metrics.resolvedRate).toBe(0.5);
    expect(metrics.compliantTurnRate).toBe(0.75);
    expect(metrics.violationCounts).toEqual({ 'too-many-questions': 1 });
  });

  it('skips a row whose metadata is not an inquiry record', () => {
    const metrics = summarizeEditorInquiries([
      { provider: 'local', metadata: { source: 'mcp' } },
      { provider: null, metadata: null },
    ]);

    expect(metrics.sessions).toBe(0);
    expect(metrics.compliantTurnRate).toBeNull();
  });
});
