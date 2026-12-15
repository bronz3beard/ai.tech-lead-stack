/**
 * Full-mode model passes (plan E3b; LR4, LR5). The script writes the exact
 * prompt for each of the top five touchpoints; a model answers it as a plain
 * completion with no tools; the answer is bound to that prompt by its SHA-256.
 * Pure: no file, model or network access here.
 */
import { createHash } from 'node:crypto';

import { z } from 'zod';

export const MODEL_PASS_SCHEMA_VERSION = 1;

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
