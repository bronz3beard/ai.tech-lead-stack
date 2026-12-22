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

  it('leaves a gap of 2 weeks after the cutoff when 5 weeks remain after it', () => {
    for (const [cutoffWeek, expected] of [
      [17, `12-17 ${b.BEFORE_AI}; now 19-24`],
      // Only 4 weeks would remain after a gap, so there is none.
      [18, `12-18 ${b.BEFORE_AI}; now 18-24`],
      [21, 'no baseline: fewer than 5 whole weeks after the cutoff'],
      [3, 'no baseline: fewer than 5 whole weeks before the cutoff'],
    ])
      assert.strictEqual(text(b.windows(weekly, { cutoffWeek })), expected);
    assert.strictEqual(b.CUTOFF_GAP_WEEKS, 2);
  });

  it('needs weekly counts, and takes the slowest window with no options', () => {
    assert.strictEqual(text(b.windows(weekly)), text(b.windows(weekly, {})));
    for (const bad of [undefined, 'x', [1.5]])
      assert.throws(() => b.windows(bad), /weekly must be whole numbers/);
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

  it('has no upper limit when a resample had a baseline of 0', () => {
    const p = b.pace({ baseline: [0, 0, 1, 1, 1], current: [3, 3, 3, 3, 3] });
    assert.deepStrictEqual([p.pct, p.low, p.high], [200, 200, null]);
    assert.ok(p.resamples < 10000, `${p.resamples}`);
    assert.strictEqual(b.NO_UPPER_LIMIT, 'no upper limit');
  });

  it('checks the seed and the number of resamples', () => {
    const input = { baseline: [0, 0, 1, 1, 1], current: fast };
    for (const [more, message] of [
      [{ seed: -1 }, /seed must be a whole number from 0 to 4294967295/],
      [{ seed: 1.5 }, /seed must be/],
      [{ resamples: 0 }, /resamples must be a whole number above 0/],
      [{ resamples: 2.5 }, /resamples must be/],
    ])
      assert.throws(() => b.pace({ ...input, ...more }), message);
    const none = /no resample had a baseline above 0/;
    const thrown = [...Array(20).keys()].filter((seed) => {
      try {
        return !b.pace({ ...input, seed, resamples: 1 });
      } catch (err) {
        return none.test(err.message);
      }
    });
    assert.ok(
      thrown.length > 0,
      'no seed left a single resample without a ratio'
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
    [{ types: { feat: 6, fix: 4 }, contributors: 7 }, true, 100],
    [{ types: { feat: 6, fix: 4 }, contributors: 9 }, false, 100],
    [{ types: { feat: 6, fix: 4 }, contributors: 2 }, true, 100],
  ])
    it(JSON.stringify(now), () => {
      const c = b.comparability(then, now);
      assert.deepStrictEqual(
        [c.comparable, c.overlapPct],
        [comparable, overlap]
      );
      assert.match(c.statement, /^Work types then: feat 60%, fix 40%; now: /);
      assert.match(c.statement, /now: \d+\.$/);
      assert.strictEqual(c.warning === null, comparable);
    });

  for (const [name, side] of [
    ['no types', { types: {}, contributors: 4 }],
    ['a count of 0 only', { types: { feat: 0 }, contributors: 4 }],
    ['a part count', { types: { feat: 1.5 }, contributors: 4 }],
    ['no contributors', { types: { feat: 3 } }],
    ['0 contributors', { types: { feat: 3 }, contributors: 0 }],
  ])
    it(`rejects ${name}, then or now`, () => {
      const message =
        /needs whole-number type counts above 0 in total and 1 or more contributors/;
      assert.throws(() => b.comparability(side, then), message);
      assert.throws(() => b.comparability(then, side), message);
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
    assert.deepStrictEqual([b.RANGE_LOW, b.RANGE_HIGH], [0.05, 0.95]);
  });

  it('names each rule that failed, with its figures', () => {
    const now = { types: { feat: 1, chore: 9 }, contributors: 9 };
    assert.strictEqual(
      b.comparability(then, now).warning,
      'Not comparable: work types overlap 10% (rule: 60% or more); contributors 4 to 9, a change of 56% of the larger team (rule: 50% or less). The pace below is shown, not used.'
    );
    assert.strictEqual(b.MAX_NEW_SHARE, 0.5);
  });

  it('measures a change of team size against the larger team, both ways', () => {
    const team = (contributors) => ({ types: { feat: 1 }, contributors });
    for (const [a, z, comparable] of [
      [4, 2, true],
      [2, 4, true],
      [9, 4, false],
      [4, 9, false],
    ])
      assert.strictEqual(
        b.comparability(team(a), team(z)).comparable,
        comparable,
        `${a} to ${z}`
      );
  });

  it('is not comparable when more than half of the people are new', () => {
    const team = (names) => ({
      types: { feat: 1 },
      contributors: names.length,
      names,
    });
    const before = team(['ana', 'ben', 'cy', 'dee']);
    const replaced = b.comparability(
      before,
      team(['eve', 'fay', 'gus', 'hal'])
    );
    assert.strictEqual(
      replaced.warning,
      'Not comparable: 4 of 4 current contributors were not in the baseline (rule: 50% or fewer). The pace below is shown, not used.'
    );
    assert.ok(!/ana|eve/.test(replaced.statement), 'a name is printed');
    const half = b.comparability(before, team(['ana', 'ben', 'eve', 'fay']));
    assert.strictEqual(half.comparable, true);
    const most = b.comparability(before, team(['ana', 'eve', 'fay']));
    assert.match(
      most.warning,
      /^Not comparable: 2 of 3 current contributors were not/
    );
  });
});
