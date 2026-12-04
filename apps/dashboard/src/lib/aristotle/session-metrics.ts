/**
 * Turns recorded Aristotle sessions into the numbers that say whether the
 * skill is useful (did people get to an answer?) and whether it keeps its own
 * rules (did replies stay inside the contract?). Pure: rows in, numbers out.
 */

import {
  InquiryRecordSchema,
  OUTCOMES,
  type Outcome,
} from '@zenithfoundry/tech-lead-stack/aristotle/outcome';
import { z } from 'zod';

// One list of verdicts for the web page and the editor tool.
export { OUTCOMES, type Outcome };

export const MODEL_LOCATIONS = ['local', 'cloud', 'unknown'] as const;
export type ModelLocation = (typeof MODEL_LOCATIONS)[number];

export interface TurnForMetrics {
  role: string;
  violations: string[];
  directAnswerRequest: boolean;
  /** Assistant turns: 'local' | 'cloud'. Null on turns stored before this existed. */
  modelLocation?: string | null;
  /** Assistant turns: rules the first draft broke before it was rewritten. */
  draftViolations?: string[];
  /** Assistant turns: questions code removed to hold the limit of three. */
  questionsCut?: number;
}

export interface SessionForMetrics {
  outcome: string | null;
  /** A second model's reading of the same transcript, when it was audited. */
  judgedOutcome?: string | null;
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
  /**
   * Replies whose first draft broke a rule, so the model was asked to rewrite
   * it. `violationCounts` describes what was sent; this is the model unaided.
   */
  rewrittenTurns: number;
  /** Replies where code removed a question even after the rewrite. */
  cutTurns: number;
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

function isOutcome(value: string | null | undefined): value is Outcome {
  return OUTCOMES.some((outcome) => outcome === value);
}

function toLocation(value: string | null | undefined): ModelLocation {
  return MODEL_LOCATIONS.find((location) => location === value) ?? 'unknown';
}

/**
 * Where a session's model ran: the location stored on its newest reply. One
 * session uses one model unless the page's settings change between turns.
 */
export function sessionLocation(session: SessionForMetrics): ModelLocation {
  const replies = session.turns.filter((turn) => turn.role === 'assistant');
  return toLocation(replies[replies.length - 1]?.modelLocation);
}

/** The same numbers as `summarizeSessions`, once per place the model ran. */
export function summarizeByLocation(
  sessions: SessionForMetrics[]
): Record<ModelLocation, AristotleMetrics> {
  const at = (location: ModelLocation) =>
    summarizeSessions(
      sessions.filter((session) => sessionLocation(session) === location)
    );
  return { local: at('local'), cloud: at('cloud'), unknown: at('unknown') };
}

export interface JudgeAgreement {
  /** Sessions that have both the user's verdict and the judge's. */
  audited: number;
  agreed: number;
  agreementRate: number | null;
}

/**
 * How often a second model, reading the transcript, reaches the verdict the
 * user gave. Low agreement means the self-reported numbers need a closer look.
 */
export function summarizeJudgeAgreement(
  sessions: SessionForMetrics[]
): JudgeAgreement {
  const audited = sessions.filter(
    (session) => isOutcome(session.outcome) && isOutcome(session.judgedOutcome)
  );
  const agreed = audited.filter(
    (session) => session.outcome === session.judgedOutcome
  ).length;
  return {
    audited: audited.length,
    agreed,
    agreementRate: rate(agreed, audited.length),
  };
}

/** One `record_inquiry_outcome` row: the provider column and its metadata. */
export interface EditorRowForMetrics {
  provider: string | null;
  metadata: unknown;
}

export interface EditorMetrics {
  /** Editor sessions that reported how they ended. */
  sessions: number;
  outcomeCounts: Record<Outcome, number>;
  resolvedRate: number | null;
  discoveredRate: number | null;
  /** Replies the agent sent for checking; a session may send none. */
  checkedTurns: number;
  compliantTurnRate: number | null;
  violationCounts: Record<string, number>;
  sessionsByLocation: Record<ModelLocation, number>;
}

const StoredInquirySchema = z.object({ aristotle: InquiryRecordSchema });

/** The telemetry service stores 'local' for a local model and the vendor otherwise. */
export function locationOfProvider(provider: string | null): ModelLocation {
  if (provider === null) return 'unknown';
  return provider === 'local' ? 'local' : 'cloud';
}

/** Rows whose metadata is not an inquiry record are skipped, not guessed at. */
export function summarizeEditorInquiries(
  rows: EditorRowForMetrics[]
): EditorMetrics {
  const outcomeCounts: Record<Outcome, number> = {
    discovered: 0,
    told: 0,
    unresolved: 0,
  };
  const sessionsByLocation: Record<ModelLocation, number> = {
    local: 0,
    cloud: 0,
    unknown: 0,
  };
  const violationCounts: Record<string, number> = {};
  let sessions = 0;
  let checkedTurns = 0;
  let compliantTurns = 0;

  for (const row of rows) {
    const parsed = StoredInquirySchema.safeParse(row.metadata);
    if (!parsed.success) continue;
    const record = parsed.data.aristotle;

    sessions += 1;
    outcomeCounts[record.outcome] += 1;
    sessionsByLocation[locationOfProvider(row.provider)] += 1;
    checkedTurns += record.assistantTurns;
    compliantTurns += record.compliantTurns;
    for (const [violation, count] of Object.entries(record.violationCounts)) {
      violationCounts[violation] = (violationCounts[violation] ?? 0) + count;
    }
  }

  return {
    sessions,
    outcomeCounts,
    resolvedRate: rate(outcomeCounts.discovered + outcomeCounts.told, sessions),
    discoveredRate: rate(outcomeCounts.discovered, sessions),
    checkedTurns,
    compliantTurnRate: rate(compliantTurns, checkedTurns),
    violationCounts,
    sessionsByLocation,
  };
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
    rewrittenTurns: assistantTurns.filter(
      (turn) => (turn.draftViolations?.length ?? 0) > 0
    ).length,
    cutTurns: assistantTurns.filter((turn) => (turn.questionsCut ?? 0) > 0)
      .length,
    directAnswerSessionRate: rate(directAnswerSessions, sessions.length),
    medianUserTurns: median(userTurnsPerSession),
  };
}
