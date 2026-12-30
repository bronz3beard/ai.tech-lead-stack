import path from 'node:path';
import { MODELS } from '../../src/lib/ai/constants';
import {
  JUDGE_MODEL,
  labelsFor,
  readPlans,
  withRecord,
} from '../critic-labels';

const plans = path.join(__dirname, '../../../../defect-library/plans');

it('gives one row per run of each plan the critic can judge', async () => {
  const cases = readPlans(plans);
  const rows = await labelsFor({ cases, judge: async () => false, runs: 2 });
  expect(rows).toHaveLength(cases.length * 2);
  expect(rows.map((r) => r.id)).not.toContain('DL-008');
  expect(rows.map((r) => r.id)).not.toContain('DL-009');
  expect(rows.find((r) => r.id === 'DL-007')).toEqual({
    id: 'DL-007',
    run: 1,
    human: true,
    judge: false,
  });
  expect(rows.filter((r) => r.id === 'DL-007').map((r) => r.run)).toEqual([
    1, 2,
  ]);
  expect(rows.some((r) => !r.human)).toBe(true);
});

it('carries the mark of a held-out plan into its rows', async () => {
  const cases = readPlans(plans);
  const rows = await labelsFor({ cases, judge: async () => true, runs: 1 });
  const heldOut = rows.filter((r) => r.heldOut);
  expect(heldOut.map((r) => r.id)).toEqual([
    'DL-013',
    'DL-014',
    'DL-015',
    'DL-016',
    'DL-017',
    'DL-018',
  ]);
  expect(heldOut.filter((r) => r.human)).toHaveLength(3);
});

it('gives the critic the plan without its right answer', () => {
  expect(readPlans(plans).every((c) => !c.plan.includes('expected:'))).toBe(
    true
  );
});

it('names the model the critic runs on: a new one needs a new measurement', () => {
  expect(JUDGE_MODEL).toBe(MODELS.CLAUDE);
});

describe('withRecord', () => {
  const add = (o: {
    text: string | null;
    modelId: string;
    measuredAt?: string;
  }) =>
    withRecord({
      isLocal: o.modelId === 'local',
      labelsFile: `defect-library/critic-labels/${o.modelId}.jsonl`,
      measuredAt: '2026-12-26',
      ...o,
    });
  const both = add({
    text: add({ text: null, modelId: 'cloud' }),
    modelId: 'local',
  });

  it('keeps the first model and marks only the local one as chosen at run time', () => {
    const { records } = JSON.parse(both);
    expect(records).toMatchObject([
      { modelId: 'cloud' },
      { modelId: 'local', chosenAtRun: true },
    ]);
    expect(records[0]).not.toHaveProperty('chosenAtRun');
  });

  it('leaves the record of another judge alone, also for the same model', () => {
    const other = JSON.parse(add({ text: null, modelId: 'cloud' }));
    other.records[0].judgeFile = 'scripts/other-judge.ts';
    const { records } = JSON.parse(
      add({ text: JSON.stringify(other), modelId: 'cloud' })
    );
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual(other.records[0]);
  });

  it('replaces the record of a model that is measured again', () => {
    const again = add({
      text: both,
      modelId: 'cloud',
      measuredAt: '2027-01-02',
    });
    expect(JSON.parse(again).records).toMatchObject([
      { modelId: 'local', measuredAt: '2026-12-26' },
      { modelId: 'cloud', measuredAt: '2027-01-02' },
    ]);
  });
});
