import { z } from 'zod';

// The governed control ladder (`.ai/control-ladder.json`). Content rules here;
// rules that compare two versions of the file live in `ladder-change.ts`.
export const LADDER_FILE_VERSION = 1;
export const LADDER_REPO_PATH = '.ai/control-ladder.json';
export const RUNG_ID_PATTERN = /^CL-[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/;

const text = z.string().trim().min(1);

const base = {
  id: z.string().regex(RUNG_ID_PATTERN),
  order: z.number().int().positive(),
  name: text,
  deterministic: z.boolean(),
  kind: z.enum([
    'computational-guide',
    'computational-sensor',
    'inferential-sensor',
    'human',
  ]),
  source: z.url({ protocol: /^https$/ }),
  addedBy: z.enum(['human', 'ai']),
  rationale: text.optional(),
};

const proposedRung = z.strictObject({ ...base, status: z.literal('proposed') });
const activeRung = z.strictObject({
  ...base,
  status: z.literal('active'),
  approvedBy: text,
  approvedAt: z.iso.date(),
});
const retiredRung = z.strictObject({
  ...base,
  status: z.literal('retired'),
  approvedBy: text.optional(),
  approvedAt: z.iso.date().optional(),
  retiredBy: text,
  retiredAt: z.iso.date(),
  reason: text,
});

export const rungSchema = z
  .discriminatedUnion('status', [proposedRung, activeRung, retiredRung])
  .superRefine((rung, ctx) => {
    if (rung.addedBy === 'ai' && rung.rationale === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['rationale'],
        message: 'a rung added by ai needs a rationale',
      });
    }
  });

export type Rung = z.infer<typeof rungSchema>;
export type RungStatus = Rung['status'];

/** Values that appear more than once under `key`. */
function duplicates(rungs: Rung[], key: 'id' | 'order') {
  const seen = new Set<string | number>();
  const repeated = new Set<string | number>();
  for (const value of rungs.map((r) => r[key])) {
    (seen.has(value) ? repeated : seen).add(value);
  }
  return [...repeated];
}

export const ladderSchema = z
  .strictObject({
    version: z.literal(LADDER_FILE_VERSION),
    reviewedAt: z.iso.date(),
    nextReviewDue: z.iso.date(),
    rungs: z.array(rungSchema).min(1),
  })
  .superRefine((ladder, ctx) => {
    if (ladder.nextReviewDue <= ladder.reviewedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['nextReviewDue'],
        message: 'nextReviewDue must be after reviewedAt',
      });
    }
    for (const key of ['id', 'order'] as const) {
      for (const value of duplicates(ladder.rungs, key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['rungs'],
          message: `duplicate rung ${key}: ${value}`,
        });
      }
    }
  });

export type Ladder = z.infer<typeof ladderSchema>;

/** W1: a message once `today` (YYYY-MM-DD) is past `nextReviewDue`, else null. */
export function reviewWarning({
  ladder,
  today,
}: {
  ladder: Ladder;
  today: string;
}): string | null {
  return today > ladder.nextReviewDue
    ? `control ladder review overdue since ${ladder.nextReviewDue}`
    : null;
}
