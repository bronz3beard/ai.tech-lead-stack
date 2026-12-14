import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  LADDER_REPO_PATH,
  ladderSchema,
  reviewWarning,
  rungSchema,
} from '../control-ladder-schema';

const proposed = {
  id: 'CL-TYPE',
  order: 10,
  name: 'Type, schema or structural constraint',
  deterministic: true,
  kind: 'computational-guide',
  source: 'https://martinfowler.com/articles/harness-engineering.html',
  addedBy: 'ai',
  rationale: 'Report section 6.2.',
  status: 'proposed',
};
const approval = { approvedBy: 'owner', approvedAt: '2026-12-12' };
const retirement = { retiredBy: 'owner', retiredAt: '2026-12-13' };
const rung = (patch: object) => ({ ...proposed, ...patch });

/** The issue paths zod reports for `input`; empty when it parses. */
const issuePaths = (input: unknown) =>
  rungSchema.safeParse(input).error?.issues.map((i) => i.path) ?? [];

describe('rungSchema', () => {
  it.each([
    ['proposed', proposed],
    ['active', rung({ status: 'active', ...approval })],
    ['retired', rung({ status: 'retired', ...retirement, reason: 'x' })],
  ])('parses a valid %s rung', (_label, input) => {
    expect(issuePaths(input)).toEqual([]);
  });

  it.each([
    ['S1 unknown key', rung({ extra: 1 }), []],
    ['S2 lower-case id', rung({ id: 'cl-type' }), ['id']],
    ['S2 empty suffix', rung({ id: 'CL-' }), ['id']],
    ['S2 no prefix', rung({ id: 'TYPE' }), ['id']],
    ['S5 active, no approvedBy', rung({ status: 'active' }), ['approvedBy']],
    ['S5 proposed with approvedAt', rung({ approvedAt: '2026-12-12' }), []],
    [
      'S5 retired no reason',
      rung({ status: 'retired', ...retirement }),
      ['reason'],
    ],
    ['S6 ai, no rationale', rung({ rationale: undefined }), ['rationale']],
  ])('rejects %s', (_label, input, path) => {
    expect(issuePaths(input)).toContainEqual(path);
  });
});

const ladder = {
  version: 1,
  reviewedAt: '2026-12-12',
  nextReviewDue: '2027-03-12',
  rungs: [proposed, rung({ id: 'CL-TEST', order: 20 })],
};
const ladderPaths = (input: unknown) =>
  ladderSchema.safeParse(input).error?.issues.map((i) => i.path) ?? [];

describe('ladderSchema', () => {
  it('parses a valid ladder', () => {
    expect(ladderPaths(ladder)).toEqual([]);
  });

  it.each([
    ['S1 unknown key', { ...ladder, extra: 1 }, []],
    [
      'S3 duplicate id',
      { ...ladder, rungs: [proposed, rung({ order: 30 })] },
      ['rungs'],
    ],
    [
      'S4 duplicate order',
      { ...ladder, rungs: [proposed, rung({ id: 'CL-X' })] },
      ['rungs'],
    ],
    [
      'S7 invalid date',
      { ...ladder, reviewedAt: '2027-13-01' },
      ['reviewedAt'],
    ],
    [
      'S7 due == reviewed',
      { ...ladder, nextReviewDue: '2026-12-12' },
      ['nextReviewDue'],
    ],
    ['S8 version 2', { ...ladder, version: 2 }, ['version']],
    ['empty rungs', { ...ladder, rungs: [] }, ['rungs']],
  ])('rejects %s', (_label, input, path) => {
    expect(ladderPaths(input)).toContainEqual(path);
  });
});

describe('reviewWarning', () => {
  const parsed = ladderSchema.parse(ladder);

  it('returns null on the due date', () => {
    expect(reviewWarning({ ladder: parsed, today: '2027-03-12' })).toBeNull();
  });

  it('W1 warns one day after the due date', () => {
    expect(reviewWarning({ ladder: parsed, today: '2027-03-13' })).toBe(
      'control ladder review overdue since 2027-03-12'
    );
  });
});

describe(`the committed ${LADDER_REPO_PATH}`, () => {
  const file = path.resolve(__dirname, '../../../../../..', LADDER_REPO_PATH);
  // Statuses change as the owner activates rungs (H1), so only what can never
  // change is pinned: rungs are never deleted, and the schema already requires
  // approvedBy/approvedAt on every active rung.
  it('parses and still holds the seven seed rungs with their order', () => {
    const ladder = ladderSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    const order = new Map(ladder.rungs.map((r) => [r.id, r.order]));
    const ids = 'CAPABILITY TYPE TEST GATE EVAL JUDGE HUMAN'.split(' ');
    expect(ids.map((id) => order.get(`CL-${id}`))).toEqual([
      5, 10, 20, 30, 40, 50, 60,
    ]);
  });

  it('keeps CL-CAPABILITY proposed (report section 6.2)', () => {
    const ladder = ladderSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    const capability = ladder.rungs.find((r) => r.id === 'CL-CAPABILITY');
    expect(capability?.status).toBe('proposed');
  });
});
