/**
 * Holds one Aristotle reply to the skill's countable rules before it is sent:
 * check the draft, ask the model once to rewrite a draft that breaks a rule,
 * then cut any question past the limit by code.
 *
 * The prompt alone does not guarantee a rule; this does for the question limit
 * (see question-cap.ts) and gives the model one chance to fix the rest. The
 * model call and the check are passed in, so the web page and the eval harness
 * run the same steps and this file stays free of any model SDK.
 */
import { capQuestions } from './question-cap';
import {
  MAX_QUESTIONS_PER_TURN,
  MAX_REFERENCES,
  REFERENCE_TAGS,
  type TurnAnalysis,
  type Violation,
} from './turn-analysis';

/** What to tell the model about each broken rule, as an instruction. */
const FIXES: Record<Violation, string> = {
  'too-many-questions': `It asks more than ${MAX_QUESTIONS_PER_TURN} questions. Keep the one that matters most (never more than ${MAX_QUESTIONS_PER_TURN}) and delete the rest.`,
  'too-many-references': `It lists more than ${MAX_REFERENCES} references. Keep the best ${MAX_REFERENCES} at most.`,
  'untagged-reference': `A reference has no type tag. Start every reference with one of: ${REFERENCE_TAGS.join(', ')}.`,
  'unverified-url':
    'It contains a link you were not given. Remove every URL that the user or a search did not give you, and name the item by title, author and search phrase, marked "(unverified, search for it)".',
  'oversized-pseudocode':
    'A code block is 40 lines or longer. Split it into blocks under 40 lines, each with its own Verify line.',
  'empty-heading':
    'A heading has nothing under it. Remove every heading you have no content for.',
  'ignored-direct-request':
    'The user asked for the answer and the draft only asks questions. Give the full answer now (rung L4): the cause in one sentence, then the answer.',
  'over-socratic-loop':
    'This would be the fifth questions-only reply in a row. Climb a rung: give a concrete hint, a named principle or a gapped example.',
};

const CHECK_LABEL = 'Automatic check';

/**
 * True when a rewrite quotes the correction it was sent: the model is talking
 * about the check instead of answering the user. Seen from a local model with
 * thinking off, which reasoned aloud in the reply.
 */
function echoesCorrection(rewrite: string, violations: Violation[]): boolean {
  const text = rewrite.toLowerCase();
  // The first sentence of each instruction names the fault in words a reply to
  // the user would not use ("It asks more than 3 questions").
  const faults = violations.map((violation) => FIXES[violation].split('. ')[0]);
  return [CHECK_LABEL, ...faults].some((phrase) =>
    text.includes(phrase.toLowerCase())
  );
}

/** The message that asks the model to rewrite a draft that broke rules. */
export function correctionPrompt(violations: Violation[]): string {
  return [
    `[${CHECK_LABEL}, not a message from the user.] Your draft above was NOT sent, because it breaks rules of the skill:`,
    ...violations.map((violation) => `- ${FIXES[violation]}`),
    "Write your reply to the user's last message again, in full, with these problems fixed and everything else kept. Do not mention this check or the draft.",
  ].join('\n');
}

/** A rewrite request: the draft that was held back and what was wrong with it. */
export interface Rewrite {
  draft: string;
  correction: string;
}

export interface EnforcedReply {
  /** The text to send. */
  reply: string;
  /** The check of `reply`, after any rewrite and cut. */
  analysis: TurnAnalysis;
  /** Model calls made: 1, or 2 when the first draft broke a rule. */
  attempts: number;
  /** Rules the first draft broke; empty when it was sent as written. */
  draftViolations: Violation[];
  /** Questions removed by code to hold the limit. */
  questionsCut: number;
}

export async function enforceReply({
  generate,
  analyze,
}: {
  /** Calls the model: with null for the first draft, with a Rewrite for the second. */
  generate: (rewrite: Rewrite | null) => Promise<string>;
  analyze: (reply: string) => TurnAnalysis;
}): Promise<EnforcedReply> {
  const draft = await generate(null);
  const draftAnalysis = analyze(draft);
  if (draftAnalysis.violations.length === 0) {
    return {
      reply: draft,
      analysis: draftAnalysis,
      attempts: 1,
      draftViolations: [],
      questionsCut: 0,
    };
  }

  // A failed rewrite must not cost the user the draft, which is usable.
  const rewritten = await generate({
    draft,
    correction: correctionPrompt(draftAnalysis.violations),
  }).catch(() => '');
  const rewrittenAnalysis = analyze(rewritten);
  const useRewrite =
    rewritten.trim() !== '' &&
    !echoesCorrection(rewritten, draftAnalysis.violations) &&
    rewrittenAnalysis.violations.length <= draftAnalysis.violations.length;

  const { text, cut } = capQuestions(useRewrite ? rewritten : draft);
  const chosenAnalysis = useRewrite ? rewrittenAnalysis : draftAnalysis;

  return {
    reply: text,
    analysis: cut > 0 ? analyze(text) : chosenAnalysis,
    attempts: 2,
    draftViolations: draftAnalysis.violations,
    questionsCut: cut,
  };
}
