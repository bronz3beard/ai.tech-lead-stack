import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  MAX_WEEKS,
  fnv1a,
  mulberry32,
  seedOf,
  simulate,
} from '../forecast/simulate.mjs';

describe('the seeded generator', () => {
  it('fnv1a matches the published 32-bit FNV-1a test values', () => {
    for (const [text, hash] of [
      ['', 0x811c9dc5],
      ['a', 0xe40c292c],
      ['foobar', 0xbf9cf968],
    ])
      assert.strictEqual(fnv1a(text), hash);
  });

  it('mulberry32 gives the same numbers for the same seed', () => {
    const next = mulberry32(1);
    const first = [next(), next(), next()];
    assert.deepStrictEqual(
      first,
      [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]
    );
    assert.notStrictEqual(mulberry32(2)(), first[0]);
  });

  it('seedOf does not depend on the order of the keys', () => {
    assert.strictEqual(seedOf({ a: 1, b: [2] }), seedOf({ b: [2], a: 1 }));
    assert.notStrictEqual(seedOf({ a: 1 }), seedOf({ a: 2 }));
  });
});

describe('simulate: weeks to finish, at the 50th, 85th and 95th percentile', () => {
  const weeks = ({ p50, p85, p95 }) => `${p50} ${p85} ${p95}`;
  const steady = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5];
  const one = [{ low: 10, high: 10 }];

  it('same inputs, same dates', () => {
    const input = { weekly: [0, 3, 8, 5, 0, 6, 4, 7, 2, 5], scopes: one };
    const again = simulate(input);
    assert.deepStrictEqual(simulate(input), again);
    assert.strictEqual(again.seed, seedOf({ ...input, trials: 10000 }));
    assert.strictEqual(again.trials, 10000);
    assert.ok(again.total.p50 <= again.total.p85);
    assert.ok(again.total.p85 <= again.total.p95);
  });

  it('a steady team has one answer', () => {
    assert.strictEqual(
      weeks(simulate({ weekly: steady, scopes: one }).total),
      '2 2 2'
    );
  });

  it('keeps the weeks in which nothing finished', () => {
    // Half the weeks finish all 10: 1 week in 50%, 3 or fewer in 87.5%, 5 or fewer in 96.9%.
    const { total } = simulate({ weekly: [0, 10], scopes: one, seed: 7 });
    assert.strictEqual(`${total.p85} ${total.p95}`, '3 5');
  });

  it('gives each feature its own weeks, in roadmap order, and draws the scope', () => {
    const scopes = [
      { low: 5, high: 5 },
      { low: 5, high: 15 },
    ];
    const { features, total } = simulate({ weekly: steady, scopes, seed: 7 });
    assert.strictEqual(weeks(features[0]), '1 1 1');
    assert.deepStrictEqual(features[1], total);
    assert.ok(total.p50 >= 2 && total.p95 === 4, weeks(total));
  });

  it('the seed can be given, and changes the draws', () => {
    const input = {
      weekly: [0, 3, 8, 5, 0, 6, 4, 7, 2, 5],
      scopes: [{ low: 40, high: 80 }],
    };
    assert.strictEqual(simulate({ ...input, seed: 7 }).seed, 7);
    assert.notDeepStrictEqual(
      simulate({ ...input, seed: 7, trials: 50 }).total,
      simulate({ ...input, seed: 8, trials: 50 }).total
    );
  });

  it('stops a trial one week past MAX_WEEKS', () => {
    const weekly = [...Array(99).fill(0), 1];
    const { total } = simulate({ weekly, scopes: [{ low: 300, high: 300 }] });
    assert.strictEqual(MAX_WEEKS, 520);
    assert.deepStrictEqual(total, { p50: 521, p85: 521, p95: 521 });
  });

  for (const [input, message] of [
    [{ weekly: undefined }, /weekly counts must be whole numbers/],
    [{ weekly: '5,5' }, /weekly counts must be whole numbers/],
    [{ scopes: undefined }, /give at least one scope/],
    [
      { weekly: [] },
      /weekly counts must be whole numbers, 0 or more, with one above 0/,
    ],
    [{ weekly: [0, 0] }, /with one above 0/],
    [{ weekly: [1.5] }, /weekly counts must be/],
    [{ scopes: [] }, /give at least one scope/],
    [
      { scopes: [{ low: 5, high: 4 }] },
      /scope 1 must be whole numbers with 0 <= low <= high/,
    ],
    [{ seed: -1 }, /seed must be a whole number from 0 to 4294967295/],
    [{ trials: 0 }, /trials must be a whole number above 0/],
  ])
    it(`rejects ${JSON.stringify(input)}`, () =>
      assert.throws(
        () => simulate({ weekly: steady, scopes: one, ...input }),
        message
      ));
});
