import { describe, it } from 'node:test';
import assert from 'node:assert';
import * as b from '../forecast/baseline.mjs';

const slow = [1, 2, 1, 2, 1, 2, 1, 2];
const fast = [4, 6, 4, 6, 4, 6, 4, 6];

describe('slowestWindow: lowest median over 8 weeks in a row', () => {
  for (const [weekly, expected] of [
    // Week 7 to 15 has the same median as 8 to 16, and comes first.
    [[...fast, ...slow, ...fast], '7-15 median 1.5'],
    // A tie goes to the earliest window.
    [[...slow, ...slow, ...fast], '0-8 median 1.5'],
    // The last 8 weeks are the current window, so they are never the baseline.
    [[...fast, ...slow], '0-8 median 5'],
    [[...slow, 1, 1, 1], 'none'],
  ])
    it(`${weekly.length} weeks`, () => {
      const w = b.slowestWindow(weekly);
      const text = w ? `${w.start}-${w.end} median ${w.median}` : 'none';
      assert.strictEqual(text, expected);
    });
});

describe('windows: the baseline and the current weeks, same length', () => {
  const weekly = [...fast, ...slow, ...fast];
  const text = (w) =>
    w.baseline
      ? `${w.baseline.start}-${w.baseline.end} ${w.baseline.label}; now ${w.current.start}-${w.current.end}`
      : w.reason;

  it('uses the weeks before the cutoff when one is known', () => {
    assert.strictEqual(
      text(b.windows(weekly, { cutoffWeek: 8 })),
      `0-8 ${b.BEFORE_AI}; now 16-24`
    );
    assert.strictEqual(
      text(b.windows(weekly, { cutoffWeek: 6 })),
      '0-6 the period before agent-assisted work; now 18-24'
    );
  });

  it('else uses the slowest window and says so', () => {
    assert.strictEqual(b.SLOWEST, 'our slowest period');
    assert.strictEqual(
      text(b.windows(weekly, {})),
      '7-15 our slowest period; now 16-24'
    );
  });

  it('gives a reason when there is too little history', () => {
    assert.match(text(b.windows(slow, {})), /^no baseline: /);
    assert.match(
      text(b.windows(weekly, { cutoffWeek: 3 })),
      /fewer than 5 whole weeks before/
    );
    assert.throws(
      () => b.windows(weekly, { cutoffWeek: 99 }),
      /cutoff week must be/
    );
  });
});

describe('pace: the change of the median weekly count, with a range', () => {
  it('is the median now over the median then, minus 1', () => {
    const p = b.pace({ baseline: slow, current: fast });
    assert.deepStrictEqual(
      [p.baselineMedian, p.currentMedian, p.pct],
      [1.5, 5, 233]
    );
    assert.ok(p.low <= p.pct && p.pct <= p.high, `${p.low} ${p.high}`);
    assert.deepStrictEqual(b.pace({ baseline: slow, current: fast }), p);
    assert.strictEqual(b.pace({ baseline: slow, current: slow }).pct, 0);
    assert.strictEqual(b.pace({ baseline: fast, current: slow }).pct, -70);
  });

  it('has no range when both windows never vary, and none at all from a zero baseline', () => {
    const flat = b.pace({
      baseline: [2, 2, 2, 2, 2],
      current: [3, 3, 3, 3, 3],
    });
    assert.deepStrictEqual([flat.pct, flat.low, flat.high], [50, 50, 50]);
    const zero = b.pace({ baseline: [0, 0, 0, 0, 5], current: fast });
    assert.deepStrictEqual(
      [zero.pct, zero.reason],
      [null, 'the baseline median is 0 items a week']
    );
  });

  it('rejects windows that are not weekly counts', () => {
    assert.throws(
      () => b.pace({ baseline: [], current: fast }),
      /baseline must be whole numbers/
    );
    assert.throws(
      () => b.pace({ baseline: slow, current: [1.5] }),
      /current must be whole numbers/
    );
  });
});

describe('comparability: type mix and contributors, always stated', () => {
  const then = { types: { feat: 6, fix: 4 }, contributors: 4 };
  for (const [now, comparable, overlap] of [
    [{ types: { feat: 5, fix: 5 }, contributors: 5 }, true, 90],
    [{ types: { feat: 1, chore: 9 }, contributors: 4 }, false, 10],
    [{ types: { feat: 6, fix: 4 }, contributors: 7 }, false, 100],
    [{ types: { feat: 6, fix: 4 }, contributors: 2 }, true, 100],
    [{ types: {}, contributors: 4 }, false, 0],
  ])
    it(JSON.stringify(now), () => {
      const c = b.comparability(then, now);
      assert.deepStrictEqual(
        [c.comparable, c.overlapPct],
        [comparable, overlap]
      );
      assert.match(c.statement, /^Work types then: feat 60%, fix 40%; now: /);
      assert.strictEqual(c.statement.endsWith(b.NOT_COMPARABLE), !comparable);
    });

  it('names its own thresholds', () => {
    assert.deepStrictEqual(
      [
        b.SLOWEST_WINDOW_WEEKS,
        b.MIN_TYPE_OVERLAP,
        b.MAX_CONTRIBUTOR_CHANGE,
        b.RESAMPLES,
      ],
      [8, 0.6, 0.5, 10000]
    );
    assert.strictEqual(b.NOT_COMPARABLE, 'not comparable: shown, not used');
  });
});
