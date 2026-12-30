import {
  calibrationFor,
  computeRates,
  judgeCalibrationSchema,
  judgeControl,
  type LabelRow,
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
  row('e', true, true),
  row('f', true, false),
  row('g', false, false),
];

describe('computeRates', () => {
  it('computes TPR and TNR from the labelled rows', () => {
    expect(computeRates(LABELS)).toEqual({
      tpr: 0.5,
      tnr: 1,
      positives: 4,
      negatives: 3,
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
const target = { id: 'src/chat.ts#generateText:1', file: 'src/chat.ts' };
const run = (records: ReturnType<typeof record>[], labels: LabelRow[] | null) =>
  judgeControl({
    judge: judge('model-a'),
    target,
    records,
    labels: new Map([['evals/labels.jsonl', labels]]),
  });

describe('judgeControl', () => {
  it('gives a control with computed rates for a matching record', () => {
    expect(run([record('model-a')], LABELS)).toEqual({
      control: {
        id: 'CL-JUDGE:scripts/judge.ts#generateObject:1:src/chat.ts#generateText:1',
        rung: 'CL-JUDGE',
        file: 'scripts/judge.ts',
        evidence:
          'model-a: TPR 0.50, TNR 1.00 (4 positive, 3 negative): it refuses 50% of the good answers (false rejects) and lets 0% of the bad ones pass (false accepts), measured 2026-12-01',
        attachedTo: ['src/chat.ts#generateText:1'],
      },
    });
  });

  it.each([
    [
      'a target outside guards',
      [record('model-a', ['src/other.ts'])],
      LABELS,
      'src/chat.ts is not in the guards of scripts/judge.ts for model-a',
    ],
    [
      'labels with no negative',
      [record('model-a')],
      [row('a', true, true)],
      'labels need 3 different answers that a person marked good and 3 marked bad; still missing: 2 good and 3 bad',
    ],
    [
      'a judge that always says yes',
      [record('model-a')],
      [...'abcdef'].map((id) => row(id, id < 'd', true)),
      'TPR 1.00, TNR 0.00 (3 positive, 3 negative): it refuses 0% of the good answers (false rejects) and lets 100% of the bad ones pass (false accepts). That proves nothing: TPR and TNR together are not more than 1, and a judge that always says yes gets 1',
    ],
    [
      'missing labels',
      [record('model-a')],
      null,
      'labels evals/labels.jsonl not readable',
    ],
    [
      'no record',
      [],
      LABELS,
      'uncalibrated for model-a (records exist for: none)',
    ],
  ])('gives no control for %s', (_label, records, labels, reason) => {
    expect(run(records, labels)).toEqual({ reason });
  });
});
