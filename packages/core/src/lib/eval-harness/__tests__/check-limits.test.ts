import { DETECTOR_LIMITS } from '../report';
import { type Files, graphOf } from './fixtures/graph-of';

/** What the table of the report says that these checks get wrong. The scan does
 * as each row says: when it learns better, the row has to change with it. */
async function checksOf(files: Files) {
  const graph = await graphOf({
    'src/ask.ts': `import OpenAI from 'openai';
const client = new OpenAI();
export async function ask(q: string) {
  if (!q.trim()) return '';
  return (await client.responses.create({ model: 'gpt-5.5', input: q })).output_text;
}
`,
    ...files,
  });
  const [{ id, present }] = graph.touchpoints.filter(
    (t) => t.file === 'src/ask.ts'
  );
  const gaps = graph.gaps.filter((g) => g.touchpointId === id);
  return { present, gaps: gaps.map((g) => g.requirement) };
}

const [, missed, wrong] = DETECTOR_LIMITS.find(
  ([name]) => name === 'Tests and evals'
) ?? ['', '', ''];

describe('the limits of the checks for tests and evals', () => {
  it('a test that fits a way out on a condition that is not known', async () => {
    const { present } = await checksOf({
      'package.json': '{ "scripts": { "test": "vitest run" } }',
      'src/ask.ts': `import OpenAI from 'openai';
const client = new OpenAI();
export async function ask(q: string) {
  if (await isOff()) return 'off';
  return (await client.responses.create({ model: 'gpt-5.5', input: q })).output_text;
}
`,
      'src/ask.test.ts': `import { expect, it } from 'vitest';
import { ask } from './ask';
it('gives a text', async () => expect((await ask('one')).length).toBeGreaterThan(0));
`,
    });
    expect(present).toContain('CL-TEST');
    expect(wrong).toContain('before the call');
  });

  it('an eval that only prints, but for a look at the length', async () => {
    const { present } = await checksOf({
      'package.json': '{ "scripts": { "eval": "tsx evals/run.ts" } }',
      'evals/run.ts': `import { ask } from '../src/ask';
const answer = await ask('one');
if (answer.length > 100) console.log('long');
console.log(answer);
`,
    });
    expect(present).toContain('CL-EVAL');
    expect(wrong).toContain('an eval that only prints');
  });

  it('an eval that nothing calls so, with a judge that is not known', async () => {
    const { gaps } = await checksOf({
      'package.json': '{ "scripts": { "smoke": "tsx scripts/smoke.ts" } }',
      'scripts/smoke.ts': `import { grade } from 'my-graders';
import { ask } from '../src/ask';
await grade(await ask('2 + 2?'), '4');
`,
    });
    expect(gaps).toContain('CL-EVAL');
    expect(missed).toContain('without a word for evals');
  });

  it('a test that ends in the code of the app before the call is no proof', async () => {
    const { present } = await checksOf({
      'package.json': '{ "scripts": { "test": "vitest run" } }',
      'src/ask.test.ts': `import { expect, it } from 'vitest';
import { ask } from './ask';
it('gives nothing for nothing', async () => expect(await ask(' ')).toBe(''));
`,
    });
    expect(present).not.toContain('CL-TEST');
  });

  it('an eval that only prints is unknown', async () => {
    const { present, gaps } = await checksOf({
      'package.json': '{ "scripts": { "eval": "tsx evals/run.ts" } }',
      'evals/run.ts': `import { ask } from '../src/ask';
for (const q of ['one', 'two']) console.log(q, await ask(q));
`,
    });
    expect([...present, ...gaps]).not.toContain('CL-EVAL');
  });

  it('an eval that nothing calls so is unknown', async () => {
    const { present, gaps } = await checksOf({
      'package.json': '{ "scripts": { "smoke": "tsx scripts/smoke.ts" } }',
      'scripts/smoke.ts': `import { ask } from '../src/ask';
if (!(await ask('2 + 2?')).includes('4')) process.exit(1);
`,
    });
    expect([...present, ...gaps]).not.toContain('CL-EVAL');
  });

  it('a manifest with another name', async () => {
    const { unreadAi } = await graphOf({
      'requirements/prod.txt': 'openai\n',
      'app/ask.py': 'def ask(client, q):\n    return client.run(q)\n',
    });
    expect(unreadAi).toEqual([]);
    const rules = DETECTOR_LIMITS.find(([name]) => name === 'SDK rules')!;
    expect(rules[1]).toContain('`requirements/prod.txt`');
  });
});
