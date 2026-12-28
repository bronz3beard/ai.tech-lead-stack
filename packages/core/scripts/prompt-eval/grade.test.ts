import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gradeAnswer, promptCaseSchema, promptCasesSchema } from './grade';
import { PROMPTS } from './prompts';

describe.each(PROMPTS)('%s', (file) => {
  const name = path.basename(file, '.md');
  const cases = promptCasesSchema.parse(
    JSON.parse(
      readFileSync(path.join(__dirname, 'cases', `${name}.json`), 'utf8')
    )
  );
  it('is a file of this repository', () => {
    expect(existsSync(path.join(__dirname, '../../../..', file))).toBe(true);
  });
  it.each(cases)('$id: every good answer passes, every bad one fails', (c) => {
    expect(c.good.filter((a) => gradeAnswer(c, a).length)).toEqual([]);
    expect(c.bad.filter((a) => !gradeAnswer(c, a).length)).toEqual([]);
  });
  it.each(cases)('$id: repeating the question is no answer', (c) => {
    expect(gradeAnswer(c, c.input)).not.toEqual([]);
  });
});

it('takes one sample answer or a list of them', () => {
  const c = promptCaseSchema.parse({
    id: 'a',
    rule: 'r',
    input: 'i',
    must: ['yes'],
    good: ['yes', 'oh yes'],
    bad: 'no',
  });
  expect(c).toMatchObject({ good: ['yes', 'oh yes'], bad: ['no'] });
});
