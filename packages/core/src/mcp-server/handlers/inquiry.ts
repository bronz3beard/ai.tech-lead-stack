import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import {
  ARISTOTLE_SKILL_NAME,
  RecordInquiryOutcomeSchema,
  summarizeInquiry,
  type InquiryRecord,
} from '../../lib/aristotle/outcome.js';
import type { ITelemetry } from '../telemetry.js';
import { withoutNulls } from './without-nulls.js';

function describe(record: InquiryRecord): string {
  const verdict = `Recorded the verdict "${record.outcome}" for this session.`;
  if (!record.rulesChecked) {
    return `${verdict} No replies were sent, so no rule was checked.`;
  }
  const broken = Object.entries(record.violationCounts)
    .map(([violation, count]) => `${violation} (${count})`)
    .join(', ');
  return (
    `${verdict} Rule check: ${record.compliantTurns} of ${record.assistantTurns} ` +
    `replies kept every rule.` +
    (broken ? ` Broken: ${broken}.` : '') +
    ' Only these counts are stored, not the conversation.'
  );
}

export class InquiryHandlers {
  constructor(private telemetry: ITelemetry) {}

  /**
   * Logic for the 'record_inquiry_outcome' tool: closes one
   * aristotle-maieutic-engine session held in an editor. Stores one
   * AnalyticsEvent row of counts; the supplied text is checked and dropped.
   */
  async handleRecordInquiryOutcome(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    const parsed = RecordInquiryOutcomeSchema.safeParse(withoutNulls(args));
    if (!parsed.success) {
      const problems = parsed.error.issues
        .map(
          (issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`
        )
        .join('; ');
      return {
        content: [{ type: 'text', text: `Error: ${problems}` }],
        isError: true,
      };
    }

    const { projectName, model, agent, sessionId, ...conversation } =
      parsed.data;
    const record = summarizeInquiry(conversation);

    const text = await this.telemetry.withAnalytics(
      ARISTOTLE_SKILL_NAME,
      projectName,
      model,
      agent,
      undefined,
      async () => describe(record),
      { kind: 'tool_call', sessionId, metadata: { aristotle: record } }
    );

    return { content: [{ type: 'text', text }], isError: false };
  }
}
