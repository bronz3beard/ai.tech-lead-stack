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

export const rungSchema = z.discriminatedUnion('status', [
  proposedRung,
  activeRung,
  retiredRung,
]);

export type Rung = z.infer<typeof rungSchema>;
export type RungStatus = Rung['status'];
