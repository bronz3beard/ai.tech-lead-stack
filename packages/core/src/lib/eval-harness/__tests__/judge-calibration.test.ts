import {
  type LabelRow,
  calibrationFor,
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
const judge = (modelId: string | null) => ({
  id: 'scripts/judge.ts#generateObject:1',
  file: 'scripts/judge.ts',
  modelId,
});

describe('calibrationFor', () => {
  it.each([
    [
      'a judge that runs another model',
      judge('model-b'),
      'uncalibrated for model-b (records exist for: model-a)',
    ],
    [
      'a model chosen at run time, even with a record',
      judge(null),
      'model id not pinned in code',
    ],
  ])('gives no record for %s', (_label, j, reason) => {
    expect(calibrationFor({ judge: j, records: [record('model-a')] })).toEqual({
      reason,
    });
  });

  it('finds the record for the literal model id', () => {
    expect(
      calibrationFor({ judge: judge('model-a'), records: [record('model-a')] })
    ).toEqual({ record: record('model-a') });
  });
});
