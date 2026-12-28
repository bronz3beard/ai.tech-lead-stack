import type { Touchpoint } from '../inventory-schema';
import { gapSchema, gapsFor, scoreTouchpoint, sortGaps } from '../scoring';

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

  it('counts what it cannot see as met, and says the result is a lower bound', () => {
    const unknown = ['control:CL-GATE', 'blast'];
    expect(
      scoreTouchpoint({ ...base, unknownInputs: ['exposure:x'], unknown })
    ).toMatchObject({
      coverage: 1,
      priority: 0,
      lowerBound: true,
      unknownInputs: ['exposure:x', ...unknown],
    });
    // Blast 0 is exact only when the blast itself is known.
    const at0 = { ...base, blast: 0 };
    expect(scoreTouchpoint({ ...at0, unknown }).lowerBound).toBe(true);
    expect(
      scoreTouchpoint({ ...at0, unknown: ['control:CL-GATE'] }).lowerBound
    ).toBe(false);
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

const ladder = {
  rungs: [
    {
      id: 'CL-EVAL',
      order: 40,
      status: 'active' as const,
      deterministic: true,
    },
    {
      id: 'CL-JUDGE',
      order: 50,
      status: 'active' as const,
      deterministic: false,
    },
  ],
};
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
  evidence: ['src/a.ts:1'],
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

  it('rejects a gap without evidence', () => {
    const ok = { ...gap, whyNotDeterministic: 'w' };
    expect(gapSchema.safeParse({ ...ok, evidence: [] }).success).toBe(false);
  });

  it('lists each unmet requirement with its text and the touchpoint score', () => {
    const touchpoint = {
      id: 'src/a.ts#generateText:1',
      file: 'src/a.ts',
      line: 7,
      class: 'text-generation',
    } as Pick<Touchpoint, 'id' | 'class' | 'file' | 'line'>;
    const requirements = {
      required: ['CL-EVAL', 'CL-JUDGE'],
      unvetted: [],
      lr7: [],
    };
    const score = scoreTouchpoint({
      blast: 2,
      requirements,
      present: ['CL-EVAL'],
      severities: [],
      recurrence: 0,
      unknownInputs: [],
    });
    const [judge, ...rest] = gapsFor({
      touchpoint,
      requirements,
      present: ['CL-EVAL'],
      score,
      ladder,
    });
    expect(rest).toEqual([]);
    expect(judge).toMatchObject({
      requirement: 'CL-JUDGE',
      deterministic: false,
      effort: 'L',
      priority: 1,
      whyNotDeterministic: expect.stringMatching(/^Open-ended text/),
      failureMode: expect.stringMatching(/^No calibrated judge/),
      evidence: ['src/a.ts:7'],
    });
  });

  it('orders by priority, then touchpoint id, then ladder order, LR7 checks last', () => {
    const g = (
      touchpointId: string,
      requirement: string,
      priority: number
    ) => ({
      ...gap,
      touchpointId,
      requirement,
      priority,
      deterministic: true,
      effort: 'L' as const,
    });
    const sorted = sortGaps({
      gaps: [
        g('b', 'CL-EVAL', 2),
        g('a', 'LR7-retry', 2),
        g('a', 'LR7-context-budget', 2),
        g('a', 'CL-JUDGE', 2),
        g('a', 'CL-EVAL', 2),
        g('z', 'CL-EVAL', 9),
      ],
      ladder,
    });
    expect(sorted.map((x) => `${x.touchpointId} ${x.requirement}`)).toEqual([
      'z CL-EVAL',
      'a CL-EVAL',
      'a CL-JUDGE',
      'a LR7-context-budget',
      'a LR7-retry',
      'b CL-EVAL',
    ]);
  });
});
