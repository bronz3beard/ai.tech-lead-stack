import { describe, it } from 'node:test';
import assert from 'node:assert';
import { capBytes as cap } from '../retro/cap.mjs';

const gate = (round) => ({ round, verdict: 'changes_requested', findings: { medium: 1 }, file: `review-r${round}.json` });
const SMALL = { schemaVersion: 1, runId: 'r', status: 'CAPPED', gates: [gate(1), gate(2)], candidates: [{ id: 'RP-01' }] };
const big = () => ({ ...structuredClone(SMALL), gates: Array.from({ length: 200 }, (_, i) => gate(i + 1)) });

const capBytes = (value, maxBytes, refresh) => cap({ value, maxBytes, refresh });

describe('hard byte cap (LR4)', () => {
  it('re-derives summary fields after every drop, so they never describe dropped data', () => {
    const out = JSON.parse(capBytes(big(), 2000, (d) => { d.gateCount = d.gates.length; }));
    assert.strictEqual(out.gateCount, out.gates.length);
  });
  it('drops the oldest gates first, records it, stays under the cap, byte-identical on a rerun', () => {
    const a = capBytes(big(), 2000);
    assert.strictEqual(a, capBytes(big(), 2000));
    const out = JSON.parse(a);
    assert.ok(a.endsWith('}\n'), 'the emitted line, newline included, is what the cap counts');
    assert.ok(Buffer.byteLength(a) <= 2000 && out.bytes === Buffer.byteLength(a));
    assert.strictEqual(out.gates.at(-1).round, 200);
    assert.deepStrictEqual(out.truncated, [{ field: 'gates', dropped: 200 - out.gates.length }]);
  });
  it('leaves a small digest untouched apart from the byte count', () => {
    const out = JSON.parse(capBytes(structuredClone(SMALL), 8000));
    assert.deepStrictEqual([out.gates.length, out.truncated], [2, []]);
  });
  it('throws when even the fixed fields do not fit', () => assert.throws(() => capBytes(big(), 100), /hard cap of 100 bytes/));
});
