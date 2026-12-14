import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loopOut } from '../retro/adapters/loop-out.mjs';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'retro');

describe('loop-out adapter', () => {
  it('reads id, status and separation, and copies no free text', async () => {
    const { runId, status, separation, ...rest } = await loopOut(path.join(FIXTURES, 'loop-run-a'));
    assert.deepStrictEqual({ runId, status, separation }, {
      runId: 'fixture-loop-a', status: 'PASSED', separation: { isolation: 'L0', criticAdvisory: false },
    });
    assert.ok(!JSON.stringify(rest).includes('SENTINEL'));
  });
  it('drops prose in pointer fields: unknown values become null or the folder name', async () => {
    const { runId, status, separation } = await loopOut(path.join(FIXTURES, 'loop-run-prose'));
    assert.deepStrictEqual({ runId, status, separation }, {
      runId: 'loop-run-prose', status: null, separation: { isolation: null, criticAdvisory: true },
    });
  });
  for (const [value, expected] of [[true, true], ['STRONG — SAME_MODEL_CRITIC', true], ['  ', false], [false, false], [1, false], [null, false]]) {
    it(`criticAdvisory ${JSON.stringify(value)} → ${expected}`, async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-adv-'));
      await writeFile(path.join(dir, 'state.json'), JSON.stringify({ criticAdvisory: value }));
      assert.strictEqual((await loopOut(dir)).separation.criticAdvisory, expected);
    });
  }
  it('turns review-rN.json into gates: verdict, severity counts and a file pointer only', async () => {
    const { gates } = await loopOut(path.join(FIXTURES, 'loop-run-a'));
    const zero = { critical: 0, high: 0, medium: 0, low: 0, info: 0, unknown: 0 };
    assert.deepStrictEqual(gates, [
      { round: 1, verdict: 'changes_requested', findings: { ...zero, high: 1, medium: 1 }, file: 'review-r1.json' },
      { round: 2, verdict: 'changes_requested', findings: { ...zero, low: 1, unknown: 1 }, file: 'review-r2.json' },
      { round: 3, verdict: 'approve', findings: zero, file: 'review-r3.json' },
    ]);
  });
  it('counts blocking/non-blocking reviews as unknown severity and reports an unparseable review as absent', async () => {
    const out = await loopOut(path.join(FIXTURES, 'loop-run-b'));
    assert.deepStrictEqual(out.gates.map((g) => [g.round, g.verdict, g.findings.unknown]), [[1, 'revise', 3]]);
    assert.deepStrictEqual(out.absent.map((a) => `${a.field}: ${a.reason}`), ['gates: unparseable review-r2.json', 'gates: unparseable review-r3.json']);
    assert.deepStrictEqual(out.scores, [{ revision: 1, score: 4 }, { revision: 2, score: 5.5 }, { revision: 3, score: 7.2 }]);
    assert.ok(!JSON.stringify(out).includes('SENTINEL'));
  });
  it('reports an unknown score shape as absent and does not fail', async () => {
    const out = await loopOut(path.join(FIXTURES, 'loop-run-c'));
    assert.strictEqual(out.scores, undefined);
    assert.deepStrictEqual(out.absent, [{ field: 'scores', reason: 'no known score shape' }, { field: 'gates', reason: 'no review-rN.json' }]);
  });
  const SHAPES = [
    [{ scores: [{ revision: 1, score: 5 }, { rev: 2, score: 6 }] }, [[1, 5], [2, 6]]],
    [{ passes: [{ revision: 1, score: 7 }] }, [[1, 7]]],
    [{ revisions: [{ rev: 1, overall: 6, passed: false }] }, [[1, 6]]],
    [{ planRounds: [{ round: 2, score: 8 }] }, [[2, 8]]],
    [{ rounds: [{ round: 1, holistic: 3 }, { round: 2, verdict: 'approve' }] }, [[1, 3]]],
    [{ revision: 2, score: 9 }, [[2, 9]]],
  ];
  it('reads the turn budget only when both numbers are recorded', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-budget-'));
    await writeFile(path.join(dir, 'state.json'), JSON.stringify({ turn: 12, turnBudget: 12 }));
    assert.deepStrictEqual((await loopOut(dir)).budget, { used: 12, limit: 12 });
    assert.strictEqual((await loopOut(path.join(FIXTURES, 'loop-run-a'))).budget, undefined);
  });
  for (const [state, expected] of SHAPES) {
    it(`normalises scores from ${Object.keys(state).join('+')}`, async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-shape-'));
      await writeFile(path.join(dir, 'state.json'), JSON.stringify(state));
      assert.deepStrictEqual((await loopOut(dir)).scores, expected.map(([revision, score]) => ({ revision, score })));
    });
  }
  it('rejects with ENOENT when state.json is missing', async () => {
    await assert.rejects(loopOut(path.join(FIXTURES, 'no-such-run')), { code: 'ENOENT' });
  });
});
