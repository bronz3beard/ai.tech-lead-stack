import {
  InquiryRecordSchema,
  RecordInquiryOutcomeSchema,
  summarizeInquiry,
} from '../outcome';

const base = { projectName: 'shop', model: 'qwen4:35b-a3b', agent: 'cline' };

describe('RecordInquiryOutcomeSchema', () => {
  it('accepts a verdict on its own', () => {
    const parsed = RecordInquiryOutcomeSchema.safeParse({
      ...base,
      outcome: 'discovered',
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects a verdict outside the three words', () => {
    const parsed = RecordInquiryOutcomeSchema.safeParse({
      ...base,
      outcome: 'great',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects replies that do not pair one to one with user turns', () => {
    const parsed = RecordInquiryOutcomeSchema.safeParse({
      ...base,
      outcome: 'told',
      userTurns: ['How do I scale my app?'],
      replies: ['What hurts today?', 'And how did you measure it?'],
    });

    expect(parsed.success).toBe(false);
  });
});

describe('summarizeInquiry', () => {
  it('records the verdict with no rule check when no replies were sent', () => {
    const record = summarizeInquiry({
      outcome: 'unresolved',
      userTurns: [],
      replies: [],
      verifiedUrls: [],
    });

    expect(record).toMatchObject({
      outcome: 'unresolved',
      rulesChecked: false,
      assistantTurns: 0,
      compliantTurns: 0,
      violationCounts: {},
    });
  });

  it('counts the replies that kept every rule and the rules the others broke', () => {
    const record = summarizeInquiry({
      outcome: 'discovered',
      userTurns: ['How do I scale my app?', 'More users, about 10x.'],
      replies: [
        'What does scale mean here?\n\n(rung L0)',
        'One? Two? Three? Four? Which of these is it?\n\n(rung L1)',
      ],
      verifiedUrls: [],
    });

    expect(record).toMatchObject({
      rulesChecked: true,
      userTurns: 2,
      assistantTurns: 2,
      compliantTurns: 1,
      violationCounts: { 'too-many-questions': 1 },
      highestRung: 1,
    });
  });

  it('accepts a link the agent says a tool returned, and flags one it does not', () => {
    const reply = (url: string) =>
      `### 📚 References (ranked, max 7)\n\n1. [Official Docs] [Guide](${url}): what it settles.`;

    const verified = summarizeInquiry({
      outcome: 'told',
      userTurns: ['Just give me the answer.'],
      replies: [reply('https://react.dev/learn')],
      verifiedUrls: ['https://react.dev/learn'],
    });
    const fromMemory = summarizeInquiry({
      outcome: 'told',
      userTurns: ['Just give me the answer.'],
      replies: [reply('https://react.dev/learn')],
      verifiedUrls: [],
    });

    expect(verified.violationCounts['unverified-url']).toBeUndefined();
    expect(fromMemory.violationCounts['unverified-url']).toBe(1);
    expect(verified.directAnswerRequest).toBe(true);
  });

  it('produces a record its own stored-row schema accepts', () => {
    const record = summarizeInquiry({
      outcome: 'told',
      userTurns: ['x'],
      replies: ['What did you try?'],
      verifiedUrls: [],
    });

    expect(InquiryRecordSchema.safeParse(record).success).toBe(true);
  });
});
