import { gapSchema, scoreTouchpoint } from '../scoring';

const requirements = {
  required: ['CL-TYPE', 'CL-GATE'],
  unvetted: [],
  lr7: [],
};
const base = {
  blast: 2,
  requirements,
  present: ['CL-TYPE'],
  severities: ['high' as const],
  recurrence: 0,
  unknownInputs: [],
};

describe('scoreTouchpoint', () => {
  it('computes the §6.4 worked example: blast 2, one high finding, coverage ½ ⇒ 4', () => {
    expect(scoreTouchpoint(base)).toEqual({
      coverage: 0.5,
      exposure: 3,
      recurrence: 0,
      priority: 4,
      lowerBound: false,
      unknownInputs: [],
    });
  });

  it('multiplies by 1 + recurrence: two retro entries ⇒ × 3', () => {
    expect(scoreTouchpoint({ ...base, recurrence: 2 }).priority).toBe(12);
  });

  it('marks a lower bound when a findings source or the retro ledger is unknown', () => {
    for (const unknown of ['exposure:clean-code', 'recurrence:retro']) {
      expect(
        scoreTouchpoint({ ...base, unknownInputs: [unknown] })
      ).toMatchObject({
        priority: 4,
        lowerBound: true,
        unknownInputs: [unknown],
      });
    }
  });

  it('is exactly 0, not a lower bound, at blast 0 or full coverage', () => {
    const unknownInputs = ['exposure:clean-code'];
    for (const s of [
      scoreTouchpoint({ ...base, blast: 0, unknownInputs }),
      scoreTouchpoint({
        ...base,
        present: ['CL-TYPE', 'CL-GATE'],
        unknownInputs,
      }),
    ])
      expect(s).toMatchObject({
        priority: 0,
        lowerBound: false,
        unknownInputs: [],
      });
  });

  it('counts LR7 checks as requirements, and no requirements as full coverage', () => {
    const lr7 = [
      { id: 'LR7-retry', met: false },
      { id: 'LR7-schema-tools', met: true },
    ];
    expect(
      scoreTouchpoint({ ...base, requirements: { ...requirements, lr7 } })
        .coverage
    ).toBe(0.5);
    expect(
      scoreTouchpoint({
        ...base,
        requirements: { required: [], unvetted: [], lr7: [] },
      }).coverage
    ).toBe(1);
  });
});

const gap = {
  touchpointId: 'src/a.ts#generateText:1',
  requirement: 'CL-JUDGE',
  deterministic: false,
  failureMode: 'f',
  cheapestControl: 'c',
  effort: 'L',
  priority: 2,
  lowerBound: false,
  unknownInputs: [],
};

describe('gaps', () => {
  it('rejects a non-deterministic gap without a one-line sentence', () => {
    expect(gapSchema.safeParse(gap).success).toBe(false);
    expect(
      gapSchema.safeParse({ ...gap, whyNotDeterministic: 'a\nb' }).success
    ).toBe(false);
    expect(
      gapSchema.safeParse({ ...gap, whyNotDeterministic: 'w' }).success
    ).toBe(true);
  });
});
