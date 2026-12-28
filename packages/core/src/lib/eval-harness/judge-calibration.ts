/**
 * The judge rule (plan E2d, §6.2 rule d, LR6): a judge counts as `CL-JUDGE`
 * for a touchpoint only with a calibration record for its literal model id
 * that guards the touchpoint's file, and TPR and TNR computed here from
 * labelled rows (never typed in) that are better than guessing. Pure: the
 * caller reads the files.
 */
import { z } from 'zod';

import { repoPath } from '../findings/audit-finding-schema';
import type { Control } from './detect-controls';

const recordSchema = z.strictObject({
  judgeFile: repoPath,
  modelId: z.string().min(1),
  labelsFile: repoPath,
  measuredAt: z.iso.date(),
  guards: z.array(repoPath).min(1),
  /** The model is chosen when the judge runs, so its code names none. */
  chosenAtRun: z.literal(true).optional(),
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

/** The rates of a judge in words, and whether they prove something: a guess gives
 * rates that add up to 1, and so does a judge that always says yes. Without both
 * human classes one rate is undefined. */
export function ratesIn(rows: readonly LabelRow[]): {
  computed: boolean;
  isProof: boolean;
  detail: string;
} {
  const { tpr, tnr, positives, negatives } = computeRates(rows);
  if (positives === 0 || negatives === 0)
    return {
      computed: false,
      isProof: false,
      detail:
        'labels need at least one human-positive and one human-negative row',
    };
  const rates = `TPR ${tpr.toFixed(2)}, TNR ${tnr.toFixed(2)} (${positives} positive, ${negatives} negative)`;
  // The sum of two rounded fractions can be a little more than 1.
  const isProof = tpr + tnr > 1 + 1e-9;
  const detail = isProof
    ? rates
    : `${rates}. That proves nothing: together they are not more than 1, and a judge that always says yes gets 1`;
  return { computed: true, isProof, detail };
}

type Judge = { id: string; file: string; modelId: string | null };

/** The calibration record for the judge's literal model id, or why none. A
 * judge with no such id takes the newest record that says its model is chosen
 * at run time. */
export function calibrationFor({
  judge,
  records,
}: {
  judge: Judge;
  records: readonly CalibrationRecord[];
}): { record: CalibrationRecord } | { reason: string } {
  const own = records.filter((r) => r.judgeFile === judge.file);
  if (judge.modelId === null) {
    const [newest] = own
      .filter((r) => r.chosenAtRun)
      .sort((a, b) => (a.measuredAt < b.measuredAt ? 1 : -1));
    return newest
      ? { record: newest }
      : { reason: 'model id not pinned in code' };
  }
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

/** The `CL-JUDGE` control judge J gives touchpoint T, or why it gives none.
 * `labels` maps each labels file to its valid rows, or null when unreadable. */
export function judgeControl({
  judge,
  target,
  records,
  labels,
}: {
  judge: Judge;
  target: { id: string; file: string };
  records: readonly CalibrationRecord[];
  labels: ReadonlyMap<string, readonly LabelRow[] | null>;
}): { control: Control } | { reason: string } {
  const found = calibrationFor({ judge, records });
  if ('reason' in found) return found;
  const { record } = found;
  if (!record.guards.includes(target.file))
    return {
      reason: `${target.file} is not in the guards of ${judge.file} for ${record.modelId}`,
    };
  const rows = labels.get(record.labelsFile);
  if (!rows) return { reason: `labels ${record.labelsFile} not readable` };
  const { isProof, detail } = ratesIn(rows);
  if (!isProof) return { reason: detail };
  return {
    control: {
      id: `CL-JUDGE:${judge.id}:${target.id}`,
      rung: 'CL-JUDGE',
      file: judge.file,
      evidence: `${record.modelId}: ${detail}, measured ${record.measuredAt}`,
      attachedTo: [target.id],
    },
  };
}
