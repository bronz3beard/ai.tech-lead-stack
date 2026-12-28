import path from 'node:path';
import { MODELS } from '../../src/lib/ai/constants';
import { JUDGE_MODEL, labelsFor, readPlans } from '../critic-labels';

const plans = path.join(__dirname, '../../../../defect-library/plans');

it('gives one row per plan the critic can judge', async () => {
  const cases = readPlans(plans);
  const rows = await labelsFor(cases, async () => false);
  expect(rows).toHaveLength(cases.length);
  expect(rows.map((r) => r.id)).not.toContain('DL-008');
  expect(rows.map((r) => r.id)).not.toContain('DL-009');
  expect(rows.find((r) => r.id === 'DL-007')).toEqual({
    id: 'DL-007',
    human: true,
    judge: false,
  });
  expect(rows.some((r) => !r.human)).toBe(true);
});

it('gives the critic the plan without its right answer', () => {
  expect(readPlans(plans).every((c) => !c.plan.includes('expected:'))).toBe(
    true
  );
});

it('names the model the critic runs on: a new one needs a new measurement', () => {
  expect(JUDGE_MODEL).toBe(MODELS.CLAUDE);
});
