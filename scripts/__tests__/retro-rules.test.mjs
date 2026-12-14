import { describe, it } from 'node:test';
import assert from 'node:assert';
import { applyRules } from '../retro/rules.mjs';

const ids = (digest) => applyRules(digest).candidates.map((c) => c.ruleId);
const gate = (round) => ({ round, verdict: 'changes_requested' });
const CLEAN = { status: 'PASSED', separation: { isolation: 'L0', criticAdvisory: false }, gates: [gate(1), gate(2)] };

describe('retro rules (loop)', () => {
  it('a clean run fires nothing', () => assert.deepStrictEqual(ids(CLEAN), []));
  it('loop.rounds: more than two gate rounds or revisions', () => {
    assert.deepStrictEqual(ids({ ...CLEAN, gates: [gate(1), gate(2), gate(3)] }), ['loop.rounds']);
    assert.deepStrictEqual(ids({ ...CLEAN, gates: undefined, scores: [1, 2, 3].map((revision) => ({ revision, score: 5 })) }), ['loop.rounds']);
  });
  for (const status of ['PARKED', 'ABORTED', 'UNREVIEWED']) {
    it(`loop.unfinished: ${status}`, () => assert.deepStrictEqual(ids({ ...CLEAN, status }), ['loop.unfinished']));
  }
  it('loop.separation: an advisory, or isolation L2/L3', () => {
    assert.deepStrictEqual(ids({ ...CLEAN, separation: { isolation: 'L0', criticAdvisory: true } }), ['loop.separation']);
    assert.deepStrictEqual(ids({ ...CLEAN, separation: { isolation: 'L3', criticAdvisory: false } }), ['loop.separation']);
  });
  it('loop.budget: CAPPED (also unfinished), or turns used reach the budget', () => {
    assert.deepStrictEqual(ids({ ...CLEAN, status: 'CAPPED' }), ['loop.unfinished', 'loop.budget']);
    assert.deepStrictEqual(ids({ ...CLEAN, budget: { used: 12, limit: 12 } }), ['loop.budget']);
    assert.deepStrictEqual(ids({ ...CLEAN, budget: { used: 9, limit: 12 } }), []);
  });
  it('candidates are rule items: numbered ids, the rung and class of the rule, digest pointers, no verify', () => {
    const [c] = applyRules({ ...CLEAN, gates: [gate(1), gate(2), gate(3)] }).candidates;
    assert.deepStrictEqual(c, {
      id: 'RP-01', source: 'rule', ruleId: 'loop.rounds', category: 'gate-friction', classification: 'mechanical',
      rung: 'CL-GATE', title: c.title, change: c.change, evidence: [{ digestKey: 'gates' }], verify: null,
    });
    assert.ok(c.title.length <= 80 && c.change.length <= 400 && !/:\/\//.test(c.title + c.change));
  });
  it('tools.failures has no structured source yet: always reported absent, never guessed', () => {
    assert.deepStrictEqual(applyRules(CLEAN).absent, [{ field: 'tools', reason: 'needs-analytics-or-transcript' }]);
  });
});
