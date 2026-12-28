import { markJudges } from '../collect-controls';
import type { Touchpoint } from '../inventory-schema';
import { calibrationFor } from '../judge-calibration';

const record = {
  judgeFile: 'evals/judge.ts',
  modelId: 'some-local-model',
  labelsFile: 'evals/labels.jsonl',
  measuredAt: '2026-12-26',
  guards: ['src/ask.ts'],
};
const judge = { id: 'judge', file: 'evals/judge.ts', modelId: null };
it('takes a record that says the model is chosen when the judge runs', () => {
  const chosen = { ...record, chosenAtRun: true as const };
  expect(calibrationFor({ judge, records: [chosen] })).toEqual({
    record: chosen,
  });
});
it('refuses a record that does not say so', () => {
  expect(calibrationFor({ judge, records: [record] })).toEqual({
    reason: 'model id not pinned in code',
  });
});
it('a model address in a helper of evals only is part of the eval', () => {
  const place = {
    file: 'evals/model.ts',
    class: 'text-generation',
    callee: 'endpoint',
    role: 'subject',
  } as Touchpoint;
  const manifests = [
    { dir: '', name: 'x', scripts: { 'judge:eval': 'tsx evals/judge.ts' } },
  ] as never;
  const role = (graph: [string, string[]][]) =>
    markJudges({ touchpoints: [place], manifests, graph: new Map(graph) })[0]
      .role;
  expect(role([['evals/judge.ts', ['evals/model.ts']]])).toBe('judge');
  expect(
    role([
      ['evals/judge.ts', ['evals/model.ts']],
      ['src/app.ts', ['evals/model.ts']],
    ])
  ).toBe('subject');
});
