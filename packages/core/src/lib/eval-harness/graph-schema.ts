/**
 * `graph.json` (plan E2h, §6.3), strict: touchpoints with their requirements
 * and scores, controls, findings and retro entries with their edges, ranked
 * gaps, judge checks, and what the script could not see. ai-impact is one
 * repo-level node (E-D6): no file edge, no priority change.
 */
import { z } from 'zod';

export const GRAPH_SCHEMA_VERSION = 1;

const text = z.string().min(1);
const ids = z.array(text);
const sourceSchema = z.strictObject({
  id: text,
  status: z.enum(['ok', 'invalid', 'partial', 'not-run', 'not-enabled']),
  file: text.nullable(),
  command: text.nullable(),
  errors: z.array(z.string()),
});
export const graphFileSchema = z.strictObject({
  schemaVersion: z.literal(GRAPH_SCHEMA_VERSION),
  generatedAt: z.iso.datetime({ offset: true }),
  mode: z.enum(['script-only', 'full']),
  ladder: z.strictObject({
    reviewedAt: z.iso.date(),
    active: ids,
    proposed: ids,
    retired: ids,
  }),
  sources: z.array(sourceSchema),
  aiImpact: z
    .strictObject({
      generatedAt: text,
      sufficient: z.boolean(),
      gitDeltas: ids,
    })
    .nullable(),
  couldNotSee: ids,
});

export type GraphFile = z.infer<typeof graphFileSchema>;
