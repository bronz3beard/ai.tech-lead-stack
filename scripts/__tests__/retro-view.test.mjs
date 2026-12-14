import { describe, it } from 'node:test';
import assert from 'node:assert';
import { CATEGORIES, categoriesWithSignal, categoryView } from '../retro/view.mjs';

const gate = (round) => ({ round, verdict: 'changes_requested', findings: { medium: 1 }, file: `review-r${round}.json` });
const cand = (id, category) => ({ id, category, source: 'rule' });
const DIGEST = {
  schemaVersion: 1, mode: 'full', runId: 'r', runKind: 'loop-out', status: 'CAPPED', separation: { isolation: 'L0' },
  scores: [{ revision: 1, score: 4 }], gates: [gate(1), gate(2)], absent: [],
  candidates: [cand('RP-01', 'gate-friction'), cand('RP-02', 'plan-quality')],
};

describe('category view (LR4: one category per model pass)', () => {
  it('lists the eight categories and which have signal; transcript-only ones never do', () => {
    assert.strictEqual(CATEGORIES.length, 8);
    assert.deepStrictEqual(categoriesWithSignal(DIGEST), ['gate-friction', 'plan-quality', 'automated-checks', 'reviewer-rules']);
    assert.deepStrictEqual(categoriesWithSignal({ ...DIGEST, gates: undefined, scores: undefined, candidates: [] }), []);
    assert.deepStrictEqual(categoriesWithSignal({ ...DIGEST, gates: [], scores: undefined, plannedVsActual: {}, friction: '', candidates: [] }), []);
  });
  it('gives one category only its own fields and candidates', () => {
    assert.deepStrictEqual(categoryView(DIGEST, 'plan-quality'), {
      schemaVersion: 1, mode: 'full', runId: 'r', runKind: 'loop-out', category: 'plan-quality',
      status: 'CAPPED', scores: DIGEST.scores, candidates: [DIGEST.candidates[1]],
    });
    assert.deepStrictEqual(Object.keys(categoryView(DIGEST, 'reviewer-rules')).slice(5), ['gates', 'candidates']);
  });
  it('handoff sees friction and each lane status only', () => {
    const d = { ...DIGEST, friction: [{ file: 'f.md' }], lanes: [{ file: 'a.md', status: 'PARKED', slices: [{ id: 'S1', rounds: 3 }] }] };
    assert.deepStrictEqual(categoryView(d, 'handoff').lanes, [{ status: 'PARKED' }]);
  });
  it("carries the category's own absent entries, e.g. a transcript-only category", () => {
    const gap = { field: 'navigation', reason: 'needs-transcript-adapter' };
    assert.deepStrictEqual(categoryView({ ...DIGEST, absent: [gap, { field: 'tools', reason: 'x' }] }, 'navigation').absent, [gap]);
    assert.strictEqual(categoryView(DIGEST, 'plan-quality').absent, undefined);
  });
  it('rejects an unknown category', () => assert.throws(() => categoryView(DIGEST, 'vibes'), /vibes/));
});
