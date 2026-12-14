import { ladderSchema, type Ladder } from '../control-ladder-schema';
import { activateRung } from '../ladder-actions';
import { checkLadderChange } from '../ladder-change';
import fixture from './fixtures/ladder-three-statuses.json';

const ladder: Ladder = ladderSchema.parse(fixture);
const today = '2026-12-13';
const expectLegal = (after: Ladder) => {
  expect(ladderSchema.safeParse(after).success).toBe(true);
  expect(checkLadderChange({ baseline: ladder, current: after })).toEqual([]);
};

const original: Ladder = JSON.parse(JSON.stringify(ladder));
/** `after` is a new ladder; the input is untouched; only rung `index` differs. */
const expectOnlyChanged = (after: Ladder, index: number, rung: object) => {
  expect(after).not.toBe(ladder);
  expect(ladder).toEqual(original);
  const rungs = ladder.rungs.map((r, i) => (i === index ? rung : r));
  expect(after).toEqual({ ...ladder, rungs });
};

describe('activateRung', () => {
  it('records approvedBy and approvedAt; the result is a legal change', () => {
    const after = activateRung({ ladder, id: 'CL-P', approvedBy: 'me', today });
    expectOnlyChanged(after, 0, {
      ...ladder.rungs[0],
      status: 'active',
      approvedBy: 'me',
      approvedAt: today,
    });
    expectLegal(after);
  });
  it.each(['CL-A', 'CL-R', 'CL-NONE'])('refuses %s (not proposed)', (id) => {
    expect(() => activateRung({ ladder, id, approvedBy: 'me', today })).toThrow(
      id
    );
  });
});
