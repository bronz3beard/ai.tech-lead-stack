import type {
  ElicitRequestFormParams,
  ElicitResult,
} from '@modelcontextprotocol/sdk/types.js';

/**
 * Shows a question in the person's editor (MCP elicitation) and returns their
 * answer, or null when the editor cannot show questions. The agent never sees
 * or answers the question: the editor asks the person directly. When `signal`
 * aborts (the call was cancelled), the question is withdrawn and it rejects.
 */
export type AskUser = (
  params: ElicitRequestFormParams,
  signal?: AbortSignal
) => Promise<ElicitResult | null>;

/** Longest reason shown to the person; the rest is cut. */
export const MAX_REASON_CHARS = 2000;

/** The question for an agent that starts a skill on its own (`ask-user` guards). */
export function approvalQuestion(input: {
  skillName: string;
  phase: string;
  reason: string;
}): ElicitRequestFormParams {
  const reason = input.reason.trim().slice(0, MAX_REASON_CHARS);
  return {
    mode: 'form',
    message: [
      `An agent wants to run the "${input.skillName}" skill (${input.phase} phase) on its own.`,
      '',
      "Why, in the agent's words:",
      reason,
      '',
      'Approve lets it run this once. Deny stops it. Other stops it and sends your note to the agent.',
    ].join('\n'),
    requestedSchema: {
      type: 'object',
      properties: {
        decision: {
          type: 'string',
          title: 'Your answer',
          oneOf: [
            { const: 'approve', title: 'Approve' },
            { const: 'deny', title: 'Deny' },
            { const: 'other', title: 'Other' },
          ],
        },
        note: {
          type: 'string',
          title: 'Other: what should the agent do instead?',
          maxLength: 1000,
        },
      },
      required: ['decision'],
    },
  };
}

/** What the person answered: approved, or not with the message for the agent. */
export function readApprovalAnswer(
  skillName: string,
  result: ElicitResult
): { approved: true } | { approved: false; message: string } {
  if (result.action === 'decline') {
    return {
      approved: false,
      message: `The user declined to run "${skillName}". Do not run it.`,
    };
  }
  if (result.action === 'cancel') {
    return {
      approved: false,
      message: `The user closed the question without answering, so "${skillName}" was not started. Do not run it unless they ask.`,
    };
  }
  const decision = result.content?.decision;
  if (decision === 'approve') return { approved: true };
  if (decision === 'other') {
    const note =
      typeof result.content?.note === 'string'
        ? result.content.note.trim()
        : '';
    return {
      approved: false,
      message: `The user did not approve "${skillName}" and answered: ${note || '(no note)'}. Follow their answer; do not run the skill unless they ask.`,
    };
  }
  return {
    approved: false,
    message: `The user denied running "${skillName}". Do not run it.`,
  };
}
