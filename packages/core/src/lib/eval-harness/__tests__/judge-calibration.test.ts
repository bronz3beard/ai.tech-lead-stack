import { judgeCalibrationSchema } from '../judge-calibration';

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
