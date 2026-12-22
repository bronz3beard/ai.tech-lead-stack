import { describe, it } from 'node:test';
import assert from 'node:assert';
import { velocity, weeklyCounts } from '../delivery-forecast.mjs';

const at = (iso) => Date.parse(iso);

describe('weeklyCounts', () => {
  // 2026-10-05 is a Monday. Weeks run Monday 00:00 to Monday 00:00, in UTC.
  const done = ['2026-10-05', '2026-10-11T23:59:59Z', '2026-10-20'].map(at);
  const counts = (since, now, times = done) =>
    weeklyCounts(times, { since: at(since), now: at(now) });

  it('counts each whole week, a week with nothing as 0', () => {
    assert.deepStrictEqual(counts('2026-10-05', '2026-10-26'), [2, 0, 1]);
    assert.deepStrictEqual(counts('2026-10-05', '2026-10-26', []), [0, 0, 0]);
  });

  it('leaves out the part weeks at both ends', () => {
    assert.deepStrictEqual(counts('2026-10-07', '2026-10-24T12:00Z'), [0]);
    assert.deepStrictEqual(counts('2026-10-07', '2026-10-12'), []);
  });

  it('keeps 7-day weeks over a clock change and a year end', () => {
    // Clocks go back on 2026-10-25 (Europe) and 2026-11-01 (United States).
    const times = ['2026-10-25T23:30:00Z', '2027-01-01'].map(at);
    const weeks = counts('2026-10-19', '2027-01-11', times);
    assert.strictEqual(weeks.join(''), '100000000010');
  });
});

describe('velocity: low, typical and high rate, or null under 5 weeks', () => {
  for (const [samples, expected] of [
    [[], null],
    [[4, 6, 5, 7], null],
    [[4, 6, 5, 7, 3], '5 weeks: 3.6 5 6.4'],
    [[0, 0, 0, 0, 0], '5 weeks: 0 0 0'],
    [[0, 0, 0, 10, 10, 10], '6 weeks: 0 5 10'],
  ])
    it(`[${samples}]`, () => {
      const v = velocity(samples);
      const text = v && `${v.weeks} weeks: ${v.low} ${v.typical} ${v.high}`;
      assert.strictEqual(text, expected);
    });
});
