import { ladderSchema, type Ladder } from '../control-ladder-schema';
import { checkLadderChange } from '../ladder-change';

const rung = (id: string, order: number, patch: object = {}) => ({
  id,
  order,
  name: `rung ${id}`,
  deterministic: true,
  kind: 'computational-guide',
  source: 'https://example.com/source',
  addedBy: 'ai',
  rationale: 'test fixture',
  status: 'proposed',
  ...patch,
});
const ladderOf = (...rungs: object[]): Ladder =>
  ladderSchema.parse({
    version: 1,
    reviewedAt: '2026-12-12',
    nextReviewDue: '2027-03-12',
    rungs,
  });
const baseline = ladderOf(rung('CL-A', 10), rung('CL-B', 20));

describe('checkLadderChange', () => {
  it('allows an identical ladder', () => {
    expect(checkLadderChange({ baseline, current: baseline })).toEqual([]);
  });

  it('C1 fails a removed rung even when another keeps the count', () => {
    const current = ladderOf(rung('CL-A', 10), rung('CL-C', 30));
    expect(checkLadderChange({ baseline, current })).toEqual([
      'rung CL-B was removed; retire it instead',
    ]);
  });

  it('C2 fails a shrink', () => {
    const current = ladderOf(rung('CL-A', 10));
    expect(checkLadderChange({ baseline, current })).toContain(
      'rung count fell from 2 to 1'
    );
  });
});
