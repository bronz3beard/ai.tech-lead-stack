import { InquiryHandlers } from '../handlers/inquiry';
import type { ITelemetry } from '../telemetry';

function setup() {
  // The sixth argument is the callback the real wrapper runs and times.
  const withAnalytics = jest.fn(
    async (...args: Parameters<ITelemetry['withAnalytics']>) => args[5]()
  );
  const handlers = new InquiryHandlers({ withAnalytics } as ITelemetry);
  return { handlers, withAnalytics };
}

const textOf = (result: { content: unknown[] }) =>
  (result.content[0] as { text: string }).text;

describe('record_inquiry_outcome', () => {
  it('rejects a call with no verdict and records nothing', async () => {
    const { handlers, withAnalytics } = setup();

    const result = await handlers.handleRecordInquiryOutcome({
      projectName: 'shop',
      model: 'claude-sonnet-5-5',
      agent: 'cursor',
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('outcome');
    expect(withAnalytics).not.toHaveBeenCalled();
  });

  it('takes null in an optional field as not given', async () => {
    const result = await setup().handlers.handleRecordInquiryOutcome({
      projectName: 'shop',
      model: 'claude-sonnet-5-5',
      agent: 'cursor',
      outcome: 'discovered',
      sessionId: null,
    });
    expect(result.isError).toBe(false);
  });

  it('records the verdict under the skill name, with the model the agent named', async () => {
    const { handlers, withAnalytics } = setup();

    const result = await handlers.handleRecordInquiryOutcome({
      projectName: 'shop',
      model: 'qwen4:35b-a3b',
      agent: 'cline',
      outcome: 'discovered',
    });

    expect(result.isError).toBe(false);
    expect(textOf(result)).toContain('no rule was checked');
    const [skill, project, model, agent, , , overrides] =
      withAnalytics.mock.calls[0];
    expect([skill, project, model, agent]).toEqual([
      'aristotle-maieutic-engine',
      'shop',
      'qwen4:35b-a3b',
      'cline',
    ]);
    expect(overrides).toMatchObject({
      kind: 'tool_call',
      metadata: { aristotle: { outcome: 'discovered', rulesChecked: false } },
    });
  });

  it('stores counts from the rule check and none of the conversation text', async () => {
    const { handlers, withAnalytics } = setup();
    const secret = 'my private stack trace';

    const result = await handlers.handleRecordInquiryOutcome({
      projectName: 'shop',
      model: 'claude-sonnet-5-5',
      agent: 'cursor',
      outcome: 'told',
      userTurns: [secret],
      replies: ['One? Two? Three? Four? Which is it?'],
    });

    expect(textOf(result)).toContain('0 of 1 replies kept every rule');
    expect(textOf(result)).toContain('too-many-questions (1)');
    const overrides = withAnalytics.mock.calls[0][6];
    expect(JSON.stringify(overrides)).not.toContain(secret);
    expect(overrides).toMatchObject({
      metadata: {
        aristotle: {
          rulesChecked: true,
          assistantTurns: 1,
          compliantTurns: 0,
          violationCounts: { 'too-many-questions': 1 },
        },
      },
    });
  });
});
