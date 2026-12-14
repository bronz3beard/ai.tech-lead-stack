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

/** One line of the labels JSONL. */
export const labelRowSchema = z.strictObject({
  id: z.string().min(1),
  human: z.boolean(),
  judge: z.boolean(),
});
export type LabelRow = z.infer<typeof labelRowSchema>;

export function computeRates(rows: readonly LabelRow[]) {
  const positives = rows.filter((r) => r.human).length;
  const negatives = rows.length - positives;
  const truePos = rows.filter((r) => r.human && r.judge).length;
  const trueNeg = rows.filter((r) => !r.human && !r.judge).length;
  return {
    tpr: positives ? truePos / positives : 0,
    tnr: negatives ? trueNeg / negatives : 0,
    positives,
    negatives,
  };
}

type Judge = { id: string; file: string; modelId: string | null };

/** The calibration record for the judge's literal model id, or why none. */
export function calibrationFor({
  judge,
  records,
}: {
  judge: Judge;
  records: readonly CalibrationRecord[];
}): { record: CalibrationRecord } | { reason: string } {
  if (judge.modelId === null) return { reason: 'model id not pinned in code' };
  const own = records.filter((r) => r.judgeFile === judge.file);
  const record = own.find((r) => r.modelId === judge.modelId);
  if (record) return { record };
  const known =
    own
      .map((r) => r.modelId)
      .sort()
      .join(', ') || 'none';
  return {
    reason: `uncalibrated for ${judge.modelId} (records exist for: ${known})`,
  };
}
