import { type LabelRow, ratesIn } from '../judge-calibration';
import { solutionFor } from '../solutions';

const rows = (given: Record<string, [human: boolean, judge: boolean]>) =>
  Object.entries(given).map(([key, [human, judge]]): LabelRow => {
    // `a again` is one more row of the answer `a`.
    const [id] = key.split(' ');
    return { id, human, judge };
  });
const GOOD: [boolean, boolean] = [true, true];
const BAD: [boolean, boolean] = [false, false];
const MISSED: [boolean, boolean] = [true, false];

describe('the answers behind the rates of a judge', () => {
  it.each([
    ['1 good and 2 bad', { a: GOOD, b: GOOD, c: BAD }],
    ['2 bad', { a: GOOD, b: GOOD, c: GOOD, d: BAD }],
    ['1 good', { a: GOOD, b: GOOD, c: BAD, d: BAD, e: BAD }],
    ['3 bad', { a: GOOD, b: GOOD, c: GOOD, d: GOOD }],
    ['2 good and 3 bad', { a: GOOD, 'a again': GOOD, 'a twice': GOOD }],
  ])('are too few: %s', (missing, given) => {
    expect(ratesIn(rows(given))).toEqual({
      computed: false,
      isProof: false,
      detail: `labels need 3 different answers that a person marked good and 3 marked bad; still missing: ${missing}`,
    });
  });

  it('count once each, and only when the judge was right each time', () => {
    const given = { a: GOOD, b: GOOD, c: GOOD, d: BAD, e: BAD, f: BAD };
    const detail = (more: Parameters<typeof rows>[0]) =>
      ratesIn(rows({ ...given, ...more })).detail;
    expect(detail({ 'a again': GOOD, 'd again': BAD })).toBe(
      'TPR 1.00, TNR 1.00 (3 positive, 3 negative)'
    );
    const once = 'TPR 0.67, TNR 1.00 (3 positive, 3 negative)';
    expect(detail({ 'a again': MISSED })).toBe(once);
    expect(detail({ 'a again': MISSED, 'a twice': GOOD })).toBe(once);
  });
});

describe('the recipe for a judge', () => {
  const recipe = (file: string) =>
    solutionFor({
      place: { class: 'text-generation', file, line: 1 },
      requirement: 'CL-JUDGE',
    });

  it('says how many answers of each kind it takes', () => {
    expect(recipe('src/f.ts').doneWhen).toContain(
      'at least 20 real answers, each with its own id, and at least 3 of them are good and 3 bad.'
    );
    expect(recipe('main.py').files[0].code).toMatch(
      /good or bad,\s+at least 3 of each\./
    );
  });
});
