import { describe, it } from 'node:test';
import assert from 'node:assert';
import { fnv1a, mulberry32, seedOf } from '../forecast/simulate.mjs';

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
