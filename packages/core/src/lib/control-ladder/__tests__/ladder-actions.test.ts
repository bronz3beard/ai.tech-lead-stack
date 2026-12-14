import { ladderSchema, type Ladder } from '../control-ladder-schema';
import { activateRung, assertInteractive, retireRung } from '../ladder-actions';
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

describe('retireRung', () => {
  it.each(['CL-P', 'CL-A'])('retires %s and keeps it (no shrink)', (id) => {
    const args = { ladder, id, retiredBy: 'me', today, reason: ' why ' };
    const after = retireRung(args);
    const index = ladder.rungs.findIndex((r) => r.id === id);
    expectOnlyChanged(after, index, {
      ...ladder.rungs[index],
      status: 'retired',
      retiredBy: 'me',
      retiredAt: today,
      reason: 'why',
    });
    expectLegal(after);
  });
  it.each([
    ['CL-P', '  ', 'reason'],
    ['CL-R', 'x', 'CL-R'],
    ['CL-NONE', 'x', 'CL-NONE'],
  ])('refuses %s with reason "%s"', (id, reason, message) => {
    const args = { ladder, id, retiredBy: 'me', today, reason };
    expect(() => retireRung(args)).toThrow(message);
  });
});

describe('assertInteractive', () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
  ])('refuses stdin TTY %s, stdout TTY %s', (stdinIsTTY, stdoutIsTTY) => {
    expect(() => assertInteractive({ stdinIsTTY, stdoutIsTTY })).toThrow(
      'needs a terminal you opened yourself'
    );
  });
  it('allows a terminal on both ends', () => {
    expect(() =>
      assertInteractive({ stdinIsTTY: true, stdoutIsTTY: true })
    ).not.toThrow();
  });
});
