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
