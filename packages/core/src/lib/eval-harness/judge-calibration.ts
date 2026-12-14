/**
 * The judge rule (plan E2d, §6.2 rule d, LR6): a judge counts as `CL-JUDGE`
 * for a touchpoint only with a calibration record for its literal model id
 * that guards the touchpoint's file, and TPR and TNR computed here from
 * labelled rows (never typed in). Pure: the caller reads the files.
 */
import { z } from 'zod';

import { repoPath } from '../findings/audit-finding-schema';

const recordSchema = z.strictObject({
  judgeFile: repoPath,
  modelId: z.string().min(1),
  labelsFile: repoPath,
  measuredAt: z.iso.date(),
  guards: z.array(repoPath).min(1),
});
export type CalibrationRecord = z.infer<typeof recordSchema>;

/** `<root>/.ai/judge-calibration.json`. */
export const judgeCalibrationSchema = z
  .strictObject({ version: z.literal(1), records: z.array(recordSchema) })
  .superRefine(({ records }, ctx) => {
    const seen = new Set<string>();
    records.forEach(({ judgeFile, modelId }, i) => {
      const key = `${judgeFile}\u0000${modelId}`;
      if (seen.has(key))
        ctx.addIssue({
          code: 'custom',
          path: ['records', i],
          message: `duplicate record for ${judgeFile} and ${modelId}`,
        });
      seen.add(key);
    });
  });
