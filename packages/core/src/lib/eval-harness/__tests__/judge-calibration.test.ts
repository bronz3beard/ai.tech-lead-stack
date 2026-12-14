import {
  type LabelRow,
  computeRates,
  judgeCalibrationSchema,
} from '../judge-calibration';

const record = (modelId: string, guards = ['src/chat.ts']) => ({
  judgeFile: 'scripts/judge.ts',
  modelId,
  labelsFile: 'evals/labels.jsonl',
  measuredAt: '2026-12-01',
  guards,
});

describe('judgeCalibrationSchema', () => {
  it('rejects two records for the same judge file and model id', () => {
    const r = judgeCalibrationSchema.safeParse({
      version: 1,
      records: [record('m'), record('m')],
    });
    expect(r.error?.issues.map((i) => i.message)).toEqual([
      'duplicate record for scripts/judge.ts and m',
    ]);
  });
});
const row = (id: string, human: boolean, judge: boolean): LabelRow => ({
  id,
  human,
  judge,
});
const LABELS = [
  row('a', true, true),
  row('b', true, false),
  row('c', false, false),
  row('d', false, false),
];

describe('computeRates', () => {
  it('computes TPR and TNR from the labelled rows', () => {
    expect(computeRates(LABELS)).toEqual({
      tpr: 0.5,
      tnr: 1,
      positives: 2,
      negatives: 2,
    });
  });
});
