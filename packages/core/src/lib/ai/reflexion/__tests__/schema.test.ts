import { asSchema } from 'ai';
import { z } from 'zod';
import {
  critiquePasses,
  CritiqueSchema,
  InterviewSchema,
  LoopParamsPatchSchema,
} from '../schema';

const SCORES = [
  'gstackDiagnosis',
  'atomicBatches',
  'productionEthos',
  'modernWeb',
  'score',
] as const;

describe('the scores of a critique', () => {
  const critique = {
    ...Object.fromEntries(SCORES.map((field) => [field, 8])),
    passed: true,
    actionableFix: '',
  };

  it.each(SCORES)('%s is a number from 0 to 10', (field) => {
    const isAccepted = (value: number) =>
      CritiqueSchema.safeParse({ ...critique, [field]: value }).success;
    for (const value of [85, -1, 10.5]) expect(isAccepted(value)).toBe(false);
    for (const value of [0, 7.5, 10]) expect(isAccepted(value)).toBe(true);
  });

  it('sends no limits to the provider, because not every one accepts them', async () => {
    const sent = JSON.stringify(await asSchema(CritiqueSchema).jsonSchema);
    expect(sent).toContain('Score between 0 and 10');
    expect(sent).not.toMatch(/"(minimum|maximum)"/);
  });
});

describe('schema.ts additions', () => {
  it('LoopParamsPatch rejects unknown keys', () => {
    const validPatch = { passThreshold: 9 };
    expect(() => LoopParamsPatchSchema.parse(validPatch)).not.toThrow();

    const invalidPatch = { passThreshold: 9, unknownKey: true };
    expect(() => LoopParamsPatchSchema.parse(invalidPatch)).toThrow(z.ZodError);
  });

  it('InterviewSchema accepts valid interview', () => {
    const validInterview = {
      runId: '123',
      revision: 1,
      recommendation: 'approve',
      questions: [
        {
          id: 'q1',
          target: 'plan',
          ref: '## Phase 0',
          question: 'Are you sure?',
          why: 'Because I said so',
        },
      ],
    };
    expect(() => InterviewSchema.parse(validInterview)).not.toThrow();
  });

  it('InterviewSchema accepts >5 questions (no maxItems constraint)', () => {
    const questions = Array.from({ length: 6 }, (_, i) => ({
      id: `q${i}`,
      target: 'plan' as const,
      ref: '## Phase 0',
      question: 'Q',
      why: 'Why',
    }));

    const validInterview = {
      runId: '123',
      revision: 1,
      recommendation: 'refine-plan' as const,
      questions,
    };
    expect(() => InterviewSchema.parse(validInterview)).not.toThrow();
  });
});

describe('critiquePasses', () => {
  it.each([
    { passed: true, score: 7, passes: true },
    { passed: false, score: 8.5, passes: true },
    { passed: false, score: 8, passes: true },
    { passed: false, score: 7.9, passes: false },
  ])('passed=$passed with $score: $passes', ({ passes, ...critique }) => {
    expect(critiquePasses(critique)).toBe(passes);
  });

  it('takes the threshold of the run', () => {
    expect(critiquePasses({ passed: false, score: 8.5 }, 9)).toBe(false);
  });
});
