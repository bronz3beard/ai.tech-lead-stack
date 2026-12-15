/**
 * Full-mode model passes (plan E3b; LR4, LR5). The script writes the exact
 * prompt for each of the top five touchpoints; a model answers it as a plain
 * completion with no tools; the answer is bound to that prompt by its SHA-256.
 * Pure: no file, model or network access here.
 */
import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { GraphFile } from './graph-schema';

export const MODEL_PASS_SCHEMA_VERSION = 1;
export const MAX_PASSES = 5;

const text = z
  .string()
  .regex(/^[^\r\n]{1,200}$/, 'one line of 1 to 200 characters')
  .refine((s) => !/https?:\/\/|www\./i.test(s), 'no URL');

export const modelPassSchema = z.strictObject({
  schemaVersion: z.literal(MODEL_PASS_SCHEMA_VERSION),
  touchpointId: z.string().min(1),
  promptSha256: z.string().regex(/^[0-9a-f]{64}$/),
  failureMode: text,
  whyNotDeterministic: text.optional(),
});
export type ModelPass = z.infer<typeof modelPassSchema>;

export const sha256 = (s: string) =>
  createHash('sha256').update(s, 'utf8').digest('hex');

/** The first five distinct touchpoints in gap order, with their top gap. */
export function passTargets(graph: GraphFile) {
  const targets: { touchpointId: string; gap: GraphFile['gaps'][number] }[] =
    [];
  for (const gap of graph.gaps) {
    if (targets.length === MAX_PASSES) break;
    if (targets.some((t) => t.touchpointId === gap.touchpointId)) continue;
    targets.push({ touchpointId: gap.touchpointId, gap });
  }
  return targets;
}

/** A file-name-safe, stable name for a touchpoint's prompt and pass files. */
export function slugFor(touchpointId: string): string {
  const safe = touchpointId.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80);
  return `${safe}-${sha256(touchpointId).slice(0, 8)}`;
}
