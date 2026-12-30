import type {
  ElicitRequestFormParams,
  ElicitResult,
} from '@modelcontextprotocol/sdk/types.js';
import { escapeText } from 'knowledge-items';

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

/** The answers to every question here. */
const ANSWERS: ElicitRequestFormParams['requestedSchema'] = {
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
};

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
    requestedSchema: ANSWERS,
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

/** One line of an agent's text: hidden characters shown, a long one cut. */
function oneLine(text: string): string {
  const line = escapeText(text);
  return line.length > MAX_REASON_CHARS
    ? `${line.slice(0, MAX_REASON_CHARS)} (cut)`
    : line;
}

/** The question before a knowledge item becomes `human-approved`. */
export function itemApprovalQuestion(input: {
  slug: string;
  summary: string;
  artifacts: string[];
  by?: string;
}): ElicitRequestFormParams {
  return {
    mode: 'form',
    message: [
      `An agent asks you to approve the knowledge item "${input.slug}".`,
      '',
      `Summary, as the item gives it: ${oneLine(input.summary)}`,
      // Never cut: a name left out would be approved without being shown.
      `Artifacts (${input.artifacts.length}): ${input.artifacts.map((name) => escapeText(name)).join(', ') || '(none)'}`,
      ...(input.by
        ? [
            `The agent wants this name saved as the approver: ${oneLine(input.by)}`,
          ]
        : []),
      '',
      'Read the item before you approve it. Approve marks its text, as it is now, as approved by a person. Deny changes nothing. Other changes nothing and sends your note to the agent.',
    ].join('\n'),
    requestedSchema: ANSWERS,
  };
}

/** Why the item stays as it was, for the agent; null when the person approved. */
export function itemNotApproved(
  slug: string,
  result: ElicitResult
): string | null {
  const why = () => {
    if (result.action === 'decline') return 'The user declined to approve it.';
    if (result.action !== 'accept')
      return 'The user closed the question without answering.';
    const { decision, note } = result.content ?? {};
    if (decision === 'approve') return null;
    if (decision === 'other')
      return `The user did not approve it and answered: ${(typeof note === 'string' && note.trim()) || '(no note)'}. Follow their answer.`;
    return 'The user denied it.';
  };
  const reason = why();
  return (
    reason &&
    `"${slug}" was not changed. ${reason} Do not ask again unless they tell you to.`
  );
}
