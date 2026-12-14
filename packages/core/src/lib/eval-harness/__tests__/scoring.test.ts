import { scoreTouchpoint } from '../scoring';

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
};

describe('scoreTouchpoint', () => {
  it('computes the §6.4 worked example: blast 2, one high finding, coverage ½ ⇒ 4', () => {
    expect(scoreTouchpoint(base)).toEqual({
      coverage: 0.5,
      exposure: 3,
      recurrence: 0,
      priority: 4,
    });
  });

  it('multiplies by 1 + recurrence: two retro entries ⇒ × 3', () => {
    expect(scoreTouchpoint({ ...base, recurrence: 2 }).priority).toBe(12);
  });
});
