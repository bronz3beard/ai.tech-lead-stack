import { ladderSchema, type Ladder } from '../control-ladder-schema';
import {
  checkLadderChange,
  checkTransitionAuthor,
  statusChanges,
} from '../ladder-change';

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
const approval = { approvedBy: 'owner', approvedAt: '2026-12-13' };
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

  it.each(['human', 'ai'])('C3 fails a new rung added active by %s', (by) => {
    const added = rung('CL-C', 30, {
      status: 'active',
      addedBy: by,
      ...approval,
    });
    const current = ladderOf(...baseline.rungs, added);
    expect(checkLadderChange({ baseline, current })).toEqual([
      'new rung CL-C must start as proposed, not active',
    ]);
  });

  it('C3 allows a new proposed rung', () => {
    const current = ladderOf(...baseline.rungs, rung('CL-C', 30));
    expect(checkLadderChange({ baseline, current })).toEqual([]);
  });

  it('C3 treats a missing baseline as empty: an active rung fails', () => {
    const current = ladderOf(
      rung('CL-A', 10, { status: 'active', ...approval })
    );
    expect(checkLadderChange({ baseline: null, current })).toHaveLength(1);
  });

  it('C3 allows a first file whose rungs are all proposed', () => {
    expect(checkLadderChange({ baseline: null, current: baseline })).toEqual(
      []
    );
  });

  it("C3 allows the owner's activation of a proposed rung", () => {
    const current = ladderOf(
      rung('CL-A', 10, { status: 'active', ...approval }),
      rung('CL-B', 20)
    );
    expect(checkLadderChange({ baseline, current })).toEqual([]);
  });

  it('C3 fails a retired rung made active again', () => {
    const retired = {
      status: 'retired',
      retiredBy: 'o',
      retiredAt: '2026-12-13',
      reason: 'x',
    };
    const before = ladderOf(rung('CL-A', 10, retired), rung('CL-B', 20));
    const current = ladderOf(
      rung('CL-A', 10, { status: 'active', ...approval }),
      rung('CL-B', 20)
    );
    expect(checkLadderChange({ baseline: before, current })).toEqual([
      'rung CL-A cannot become active again once retired',
    ]);
  });
});

describe('checkLadderChange C4–C6', () => {
  const active = rung('CL-A', 10, { status: 'active', ...approval });
  const retire = {
    status: 'retired',
    retiredBy: 'o',
    retiredAt: '2026-12-14',
    reason: 'x',
  };
  const retired = rung('CL-A', 10, retire);
  const change = (before: object, after: object) =>
    checkLadderChange({ baseline: ladderOf(before), current: ladderOf(after) });

  it.each([
    ['addedBy', { addedBy: 'human' }],
    ['source', { source: 'https://example.com/other' }],
  ])('C4 fails a change to %s', (key, patch) => {
    expect(change(rung('CL-A', 10), rung('CL-A', 10, patch))).toEqual([
      `rung CL-A: ${key} cannot change`,
    ]);
  });

  it('C5 fails active → proposed', () => {
    expect(change(active, rung('CL-A', 10))).toEqual([
      'rung CL-A cannot go back from active to proposed',
    ]);
  });

  it('C5 fails retired → proposed', () => {
    expect(change(retired, rung('CL-A', 10))).toContainEqual(
      'rung CL-A cannot go back from retired to proposed'
    );
  });

  it.each([
    ['proposed → retired', rung('CL-A', 10), retired],
    ['active → retired', active, rung('CL-A', 10, { ...retire, ...approval })],
    [
      'a renamed proposed rung',
      rung('CL-A', 10),
      rung('CL-A', 10, { name: 'new' }),
    ],
  ])('allows %s', (_label, before, after) => {
    expect(change(before, after)).toEqual([]);
  });

  it.each([
    ['deterministic', { deterministic: false }],
    ['order', { order: 15 }],
    ['approvedBy', { approvedBy: 'someone-else' }],
  ])('C6 fails a change to %s of an active rung', (key, patch) => {
    expect(change(active, { ...active, ...patch })).toEqual([
      `active rung CL-A: ${key} cannot change; retire it and propose a new id`,
    ]);
  });

  it.each([
    ['reason', { reason: 'other' }],
    ['source', { source: 'https://example.com/other' }],
  ])('C6 fails a change to %s of a retired rung, once', (_key, patch) => {
    expect(change(retired, { ...retired, ...patch })).toEqual([
      'retired rung CL-A cannot change',
    ]);
  });
});

describe('checkTransitionAuthor (C8)', () => {
  const owners = ['bronz3beard'];
  const activated = ladderOf(
    rung('CL-A', 10, { status: 'active', ...approval }),
    rung('CL-B', 20)
  );
  const check = (current: Ladder, author: string, from = baseline) =>
    checkTransitionAuthor({ baseline: from, current, author, owners });

  it('fails the direct edit: an agent activates a rung, approvedBy filled in', () => {
    expect(check(activated, 'some-agent[bot]')).toEqual([
      'rung CL-A proposed→active needs a pull request by an owner of .ai/control-ladder.json; some-agent[bot] is not one',
    ]);
  });

  it('passes the same change by an owner, in any letter case', () => {
    expect(check(activated, 'bronz3beard')).toEqual([]);
    expect(check(activated, 'Bronz3Beard')).toEqual([]);
  });

  it('fails active → retired by a non-owner', () => {
    const retire = { retiredBy: 'x', retiredAt: '2026-12-14', reason: 'r' };
    const patch = { status: 'retired', ...approval, ...retire };
    const retired = ladderOf(rung('CL-A', 10, patch), rung('CL-B', 20));
    expect(check(retired, 'someone', activated)).toEqual([
      expect.stringMatching(/^rung CL-A active→retired needs/),
    ]);
  });

  it('lets anyone propose a new rung, which is not a status change', () => {
    const grown = ladderOf(
      rung('CL-A', 10),
      rung('CL-B', 20),
      rung('CL-C', 30)
    );
    expect(statusChanges({ baseline, current: grown })).toEqual([]);
    expect(check(grown, 'some-agent[bot]')).toEqual([]);
  });
});
