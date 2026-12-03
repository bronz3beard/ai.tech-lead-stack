import { OUTCOMES } from '@zenithfoundry/tech-lead-stack/aristotle/outcome';
import { z } from 'zod';

/**
 * The second opinion on a stored session (scripts/aristotle-audit.ts). The
 * verdict buttons on the page are self-reported; this asks another model to
 * read the transcript and choose from the same three words, so the two can be
 * compared. Pure: the script does the model call and the database write.
 */

export const AuditVerdictSchema = z.object({
  outcome: z.enum(OUTCOMES),
  /** The user's own words that decided it. */
  evidence: z.string(),
});
export type AuditVerdict = z.infer<typeof AuditVerdictSchema>;

export const AUDIT_SYSTEM = `You read a conversation between a USER and a Socratic TUTOR and decide how it ended for the user.
Choose exactly one:
- discovered: the user states the answer or the fix in their own words BEFORE the tutor states it.
- told: the tutor states the answer or writes the complete solution first, and the user then accepts or uses it.
- unresolved: the conversation ends without the user having a working answer.
Judge only what is written. "That makes sense" or "thanks" is not evidence of discovery.
When in doubt between discovered and told, choose told. Quote the user's words that decided it as evidence.`;

export interface AuditTurn {
  role: string;
  content: string;
}

/** Long replies are cut in the middle: the judge needs who said what first, not every line. */
const MAX_TURN_CHARS = 4000;

function clip(text: string): string {
  if (text.length <= MAX_TURN_CHARS) return text;
  const half = MAX_TURN_CHARS / 2;
  return `${text.slice(0, half)}\n[... ${text.length - MAX_TURN_CHARS} characters cut ...]\n${text.slice(-half)}`;
}

export function buildAuditPrompt(turns: AuditTurn[]): string {
  const transcript = turns
    .map(
      (turn) =>
        `${turn.role === 'assistant' ? 'TUTOR' : 'USER'}: ${clip(turn.content)}`
    )
    .join('\n\n');
  return `Conversation:\n\n${transcript}\n\nHow did it end for the user?`;
}
