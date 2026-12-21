/**
 * How one Aristotle session ended, and what is stored about it when the
 * session ran in an editor (the `record_inquiry_outcome` MCP tool).
 *
 * The web page stores whole conversations in its own tables. An editor session
 * stores this record only: counts, never the text of the conversation.
 */
import { z } from 'zod';
import {
  analyzeConversation,
  isDirectAnswerRequest,
  type SearchSource,
} from './turn-analysis';

/** Name of the skill file, and the name every Aristotle telemetry row carries. */
export const ARISTOTLE_SKILL_NAME = 'aristotle-maieutic-engine';

/**
 * The user's own verdict on a session.
 * - discovered: they worked it out themselves, which is what the skill is for.
 * - told: they got there, but needed the direct answer.
 * - unresolved: they did not get to an answer.
 */
export const OUTCOMES = ['discovered', 'told', 'unresolved'] as const;
export type Outcome = (typeof OUTCOMES)[number];

const MAX_TURNS = 200;
const MAX_TURN_CHARS = 60_000;
const turnList = z.array(z.string().max(MAX_TURN_CHARS)).max(MAX_TURNS);

/** Arguments of the `record_inquiry_outcome` MCP tool. */
export const RecordInquiryOutcomeSchema = z
  .object({
    projectName: z.string().trim().min(1),
    model: z.string().trim().min(1),
    agent: z.string().trim().min(1),
    outcome: z.enum(OUTCOMES),
    userTurns: turnList.default([]),
    replies: turnList.default([]),
    verifiedUrls: z.array(z.string().url()).max(100).default([]),
    sessionId: z.string().trim().min(1).max(128).optional(),
  })
  .refine(
    (args) =>
      args.replies.length === 0 ||
      args.replies.length === args.userTurns.length,
    {
      message:
        '"replies" and "userTurns" must have the same length: userTurns[i] is the message replies[i] answered. Omit both to record only the verdict.',
      path: ['replies'],
    }
  );
export type RecordInquiryOutcomeArgs = z.infer<
  typeof RecordInquiryOutcomeSchema
>;

/** Stored under `metadata.aristotle` on the AnalyticsEvent row. */
export const InquiryRecordSchema = z.object({
  surface: z.literal('editor'),
  outcome: z.enum(OUTCOMES),
  /** False when the agent sent no replies, so no rule was checked. */
  rulesChecked: z.boolean(),
  userTurns: z.number().int().nonnegative(),
  assistantTurns: z.number().int().nonnegative(),
  /** Replies that broke none of the skill's countable rules. */
  compliantTurns: z.number().int().nonnegative(),
  violationCounts: z.record(z.string(), z.number().int().positive()),
  /** The user asked to skip the questions ("just tell me") at least once. */
  directAnswerRequest: z.boolean(),
  /** Highest Hint Ladder rung a reply labelled, when any did. */
  highestRung: z.number().int().min(0).max(4).nullable(),
});
export type InquiryRecord = z.infer<typeof InquiryRecordSchema>;

/**
 * Runs the same rule checks the web page runs on the replies an editor agent
 * supplied, and keeps only the counts.
 *
 * `verifiedUrls` are links the agent says a tool returned in the session; they
 * are taken on trust, which the web page never has to do.
 */
export function summarizeInquiry({
  outcome,
  userTurns,
  replies,
  verifiedUrls,
}: Pick<
  RecordInquiryOutcomeArgs,
  'outcome' | 'userTurns' | 'replies' | 'verifiedUrls'
>): InquiryRecord {
  const searchSources: SearchSource[] = verifiedUrls.map((url) => ({ url }));
  const analyses = analyzeConversation({ userTurns, replies, searchSources });

  const violationCounts: Record<string, number> = {};
  for (const violation of analyses.flatMap((analysis) => analysis.violations)) {
    violationCounts[violation] = (violationCounts[violation] ?? 0) + 1;
  }
  const rungs = analyses.flatMap((analysis) =>
    analysis.rung === null ? [] : [analysis.rung]
  );

  return {
    surface: 'editor',
    outcome,
    rulesChecked: replies.length > 0,
    userTurns: userTurns.length,
    assistantTurns: replies.length,
    compliantTurns: analyses.filter(
      (analysis) => analysis.violations.length === 0
    ).length,
    violationCounts,
    directAnswerRequest: userTurns.some(isDirectAnswerRequest),
    highestRung: rungs.length > 0 ? Math.max(...rungs) : null,
  };
}
