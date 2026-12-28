/**
 * `graph.json` (plan E2h, §6.3), strict: touchpoints with their requirements
 * and scores, controls, findings and retro entries with their edges, ranked
 * gaps, judge checks, and what the script could not see. ai-impact is one
 * repo-level node (E-D6): no file edge, no priority change.
 */
import { z } from 'zod';

import { stackLanguageSchema } from '../stack/stack';
import { touchpointSchema, unreadAiSchema } from './inventory-schema';
import { gapSchema } from './scoring';

/** 3: `stack` has `coverage`, a touchpoint its `unknown`, an LR7 check may be
 * unknown (`met: null`). 4: a gap has its `evidence`. 5: `notes`.
 * 6: `unreadAi`. */
export const GRAPH_SCHEMA_VERSION = 6;

const text = z.string().min(1);
const ids = z.array(text);
const sourceSchema = z.strictObject({
  id: text,
  status: z.enum(['ok', 'invalid', 'partial', 'not-run', 'not-enabled']),
  file: text.nullable(),
  command: text.nullable(),
  errors: z.array(z.string()),
});
const scoredTouchpointSchema = touchpointSchema.extend({
  requirements: z.strictObject({
    required: ids,
    unvetted: z.array(
      z.strictObject({ id: text, status: z.enum(['proposed', 'retired']) })
    ),
    lr7: z.array(z.strictObject({ id: text, met: z.boolean().nullable() })),
  }),
  present: ids,
  /** What the script cannot see here, whatever the priority: `control:<rung>`,
   * `lr7:<check>` or `blast`. */
  unknown: ids,
  score: z.strictObject({
    coverage: z.number().min(0).max(1),
    exposure: z.number().min(0),
    recurrence: z.number().int().min(0),
    priority: z.number().min(0),
    lowerBound: z.boolean(),
    unknownInputs: ids,
  }),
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
  touchpoints: z.array(scoredTouchpointSchema),
  controls: z.array(
    z.strictObject({
      id: text,
      rung: text,
      file: text.nullable(),
      evidence: text,
      attachedTo: ids,
    })
  ),
  findings: z.array(
    z.strictObject({
      id: text,
      source: text,
      file: text,
      severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
      category: text,
    })
  ),
  retroEntries: z.array(
    z.strictObject({ id: text, file: text, status: text.nullable() })
  ),
  edges: z.array(
    z.strictObject({
      from: text,
      to: text,
      kind: z.enum(['finding', 'retro-entry']),
    })
  ),
  gaps: z.array(gapSchema),
  /** Why a check is unknown: the files that may hold it. */
  notes: z.array(
    z.strictObject({
      touchpointId: text,
      /** A rung id or an LR7 check id. */
      rung: text,
      state: z.literal('unknown'),
      evidence: ids.min(1),
    })
  ),
  checks: z.array(
    z.strictObject({
      id: z.enum(['P15', 'P21']),
      subject: text,
      computed: z.boolean(),
      detail: text,
    })
  ),
  couldNotSee: ids,
  unreadAi: unreadAiSchema,
  stack: z.array(stackLanguageSchema),
  filesRead: z.number().int().min(0),
});

export type GraphFile = z.infer<typeof graphFileSchema>;
