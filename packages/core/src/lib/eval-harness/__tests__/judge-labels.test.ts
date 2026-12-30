import {
  agreementIn,
  type LabelRow,
  labelRowSchema,
  ratesIn,
} from '../judge-calibration';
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
      'TPR 1.00, TNR 1.00 (3 positive, 3 negative): it refuses 0% of the good answers (false rejects) and lets 0% of the bad ones pass (false accepts). Asked more than once about 2 answers, it said the same each time for 100% of them'
    );
    const once =
      /^TPR 0.67, TNR 1.00 \(3 positive, 3 negative\): it refuses 33% of the good answers .* for 0% of them$/;
    expect(detail({ 'a again': MISSED })).toMatch(once);
    expect(detail({ 'a again': MISSED, 'a twice': GOOD })).toMatch(once);
  });

  it('say nothing about agreement when each was judged once', () => {
    const given = { a: GOOD, b: GOOD, c: GOOD, d: BAD, e: BAD, f: BAD };
    expect(ratesIn(rows(given)).detail).not.toContain('more than once');
  });

  it('agree or not: always wrong is the same answer each time', () => {
    const always = { a: MISSED, 'a again': MISSED, b: GOOD, 'b again': MISSED };
    expect(agreementIn(rows(always))).toEqual({ repeated: 2, share: 0.5 });
    expect(agreementIn(rows({ a: GOOD, b: BAD }))).toBeNull();
  });

  describe('that nobody tuned the judge on', () => {
    const LET_THROUGH: [boolean, boolean] = [false, true];
    const known = { a: GOOD, b: GOOD, c: GOOD, d: BAD, e: BAD, f: BAD };
    const heldOut = (given: Parameters<typeof rows>[0]) =>
      rows(given).map((row) => ({ ...row, heldOut: true as const }));

    it('have rates of their own', () => {
      const own = { u: GOOD, v: GOOD, w: MISSED, x: BAD, y: BAD, z: BAD };
      const { isProof, detail } = ratesIn([...rows(known), ...heldOut(own)]);
      expect(isProof).toBe(true);
      expect(detail).toMatch(/^TPR 1.00, TNR 1.00 \(3 positive, 3 negative\)/);
      expect(detail).toContain(
        'On held-out answers, which it was not tuned on: TPR 0.67, TNR 1.00 (3 positive, 3 negative)'
      );
    });

    it('take the proof away when it does no better there than a guess', () => {
      const own = {
        ...{ u: GOOD, v: GOOD, w: GOOD },
        ...{ x: LET_THROUGH, y: LET_THROUGH, z: LET_THROUGH },
      };
      const { computed, isProof, detail } = ratesIn([
        ...rows(known),
        ...heldOut(own),
      ]);
      expect({ computed, isProof }).toEqual({ computed: true, isProof: false });
      expect(detail).toContain('That proves nothing');
    });

    it('are too few for rates of their own, and the others still count', () => {
      const { isProof, detail } = ratesIn([
        ...rows(known),
        ...heldOut({ u: GOOD }),
      ]);
      expect(isProof).toBe(true);
      expect(detail).toContain('still missing: 2 good and 3 bad');
    });

    it('count apart in every run once one run of them is marked', () => {
      const own = { u: GOOD, v: GOOD, w: GOOD, x: BAD, y: BAD, z: BAD };
      const { detail } = ratesIn([
        ...rows(known),
        ...rows(own),
        ...heldOut(own),
      ]);
      expect(detail.match(/3 positive, 3 negative/g)).toHaveLength(2);
    });

    it('are the rates when every answer is held out', () => {
      const { isProof, detail } = ratesIn(heldOut(known));
      expect(isProof).toBe(true);
      expect(detail).not.toContain('On held-out answers');
    });
  });

  it('may have the number of the run and the mark, or neither', () => {
    const row = { id: 'a', human: true, judge: true };
    for (const more of [{}, { run: 2 }, { run: 1, heldOut: true }])
      expect(labelRowSchema.safeParse({ ...row, ...more }).success).toBe(true);
    for (const more of [{ run: 0 }, { heldOut: 'yes' }, { rate: 1 }])
      expect(labelRowSchema.safeParse({ ...row, ...more }).success).toBe(false);
  });
});

describe('the recipe for a judge', () => {
  const recipe = (file: string) =>
    solutionFor({
      place: { class: 'text-generation', file, line: 1 },
      requirement: 'CL-JUDGE',
    });

  it.each(['src/f.ts', 'main.py'])(
    'says for %s how many answers of each kind it takes',
    (file) => {
      expect(recipe(file).doneWhen).toContain(
        'at least 20 real answers, each with its own id, and at least 3 of them are good and 3 bad.'
      );
    }
  );
});
