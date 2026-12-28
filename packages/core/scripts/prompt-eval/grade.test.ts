import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gradeAnswer, promptCasesSchema } from './grade';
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
  it.each(cases)('$id: the good answer passes, the bad one fails', (c) => {
    expect(gradeAnswer(c, c.good)).toEqual([]);
    expect(gradeAnswer(c, c.bad)).not.toEqual([]);
  });
});
