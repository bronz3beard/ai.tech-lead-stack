/**
 * Turns recorded Aristotle sessions into the numbers that say whether the
 * skill is useful (did people get to an answer?) and whether it keeps its own
 * rules (did replies stay inside the contract?). Pure: rows in, numbers out.
 */

/**
 * The user's own verdict on a session.
 * - discovered: they worked it out themselves, which is what the skill is for.
 * - told: they got there, but needed the direct answer.
 * - unresolved: they did not get to an answer.
 */
export const OUTCOMES = ['discovered', 'told', 'unresolved'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface TurnForMetrics {
  role: string;
  violations: string[];
  directAnswerRequest: boolean;
}

export interface SessionForMetrics {
  outcome: string | null;
  turns: TurnForMetrics[];
}

export interface AristotleMetrics {
  sessions: number;
  ratedSessions: number;
  outcomeCounts: Record<Outcome, number>;
  /** Share of rated sessions where the user got to an answer either way. */
  resolvedRate: number | null;
  /** Share of rated sessions where the user worked it out themselves. */
  discoveredRate: number | null;
  assistantTurns: number;
  /** Share of assistant turns that broke none of the skill's rules. */
  compliantTurnRate: number | null;
  violationCounts: Record<string, number>;
  /** Share of sessions where the user asked to skip the questions. */
  directAnswerSessionRate: number | null;
  medianUserTurns: number | null;
}

/** A rate is unknown, not zero, when there is nothing to divide by. */
function rate(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function isOutcome(value: string | null): value is Outcome {
  return OUTCOMES.some((outcome) => outcome === value);
}

export function summarizeSessions(
  sessions: SessionForMetrics[]
): AristotleMetrics {
  const outcomeCounts: Record<Outcome, number> = {
    discovered: 0,
    told: 0,
    unresolved: 0,
  };
  for (const session of sessions) {
    if (isOutcome(session.outcome)) outcomeCounts[session.outcome] += 1;
  }
  const ratedSessions =
    outcomeCounts.discovered + outcomeCounts.told + outcomeCounts.unresolved;

  const assistantTurns = sessions.flatMap((session) =>
    session.turns.filter((turn) => turn.role === 'assistant')
  );
  const violationCounts: Record<string, number> = {};
  for (const violation of assistantTurns.flatMap((turn) => turn.violations)) {
    violationCounts[violation] = (violationCounts[violation] ?? 0) + 1;
  }

  const userTurnsPerSession = sessions.map(
    (session) => session.turns.filter((turn) => turn.role === 'user').length
  );
  const directAnswerSessions = sessions.filter((session) =>
    session.turns.some((turn) => turn.directAnswerRequest)
  ).length;

  return {
    sessions: sessions.length,
    ratedSessions,
    outcomeCounts,
    resolvedRate: rate(
      outcomeCounts.discovered + outcomeCounts.told,
      ratedSessions
    ),
    discoveredRate: rate(outcomeCounts.discovered, ratedSessions),
    assistantTurns: assistantTurns.length,
    compliantTurnRate: rate(
      assistantTurns.filter((turn) => turn.violations.length === 0).length,
      assistantTurns.length
    ),
    violationCounts,
    directAnswerSessionRate: rate(directAnswerSessions, sessions.length),
    medianUserTurns: median(userTurnsPerSession),
  };
}
