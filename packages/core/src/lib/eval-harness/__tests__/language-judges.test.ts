/** A judge with a record beside a call in a language that is not parsed: it says
 * how good the answers are, not that an eval runs the call. */
import type { Files } from './fixtures/graph-of';
import { CALLS } from './fixtures/language-calls';
import { plainStateOf, stateOf } from './fixtures/state-of';

const JUDGE = 'evals/judge-ask.mts';
const LABELS = 'evals/judge-ask-labels.jsonl';
const ANSWERS = 'evals/judge-ask-answers.json';
const RECORDS = '.ai/judge-calibration.json';
const PACKAGE = 'package.json';

const judge = (
  more = ''
) => `import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { anthropic } from '@ai-sdk/anthropic';
import { generateText, Output } from 'ai';
import { z } from 'zod';

const rows: string[] = [];
for (const row of JSON.parse(readFileSync('${ANSWERS}', 'utf8'))) {
  const { id, answer, human } = row;
  ${more}
  const { output } = await generateText({
    model: anthropic('claude-sonnet-5'),
    output: Output.object({ schema: z.object({ good: z.boolean() }) }),
    prompt: answer,
  });
  rows.push(JSON.stringify({ id, human, judge: output.good }));
}
writeFileSync('${LABELS}', rows.join('\\n'));
`;
const record = (guards: string, judgeFile = JUDGE) =>
  JSON.stringify({
    version: 1,
    records: [
      {
        judgeFile,
        modelId: 'claude-sonnet-5',
        labelsFile: LABELS,
        measuredAt: '2026-12-24',
        guards: [guards],
      },
    ],
  });
/** Three of each kind, all judged as the person did. */
const MEASURED = [1, 2, 3, 4, 5, 6]
  .map((n) => JSON.stringify({ id: `${n}`, human: n > 3, judge: n > 3 }))
  .join('\n');
const judged = (file: string): Files => ({
  [JUDGE]: judge(),
  [ANSWERS]: '[]',
  [LABELS]: MEASURED,
  [RECORDS]: record(file),
  [PACKAGE]: '{"scripts":{"judge-ask:eval":"node evals/judge-ask.mts"}}',
});

describe.each(CALLS)('%s', (_name, file, code) => {
  const repo = { [file]: code };
  it('still has no eval once a judge has run', async () => {
    const all = { ...repo, ...judged(file) };
    expect(await stateOf(all, file, 'CL-JUDGE')).toBe('present');
    expect(await stateOf(all, file, 'CL-EVAL')).toBe('gap');
  });
  it('still has none before the judge has run', async () => {
    const { [LABELS]: _labels, ...built } = judged(file);
    const all = { ...repo, ...built };
    expect(await stateOf(all, file, 'CL-JUDGE')).toBe(`unknown ${RECORDS}`);
    expect(await stateOf(all, file, 'CL-EVAL')).toBe('gap');
  });
});

describe('a file that may be more than a judge', () => {
  const [, file, code] = CALLS[0];
  const evalOf = (files: Files) =>
    stateOf({ [file]: code, ...judged(file), ...files }, file, 'CL-EVAL');

  const NO_ANSWERS = `${JUDGE}: it has no cases, or their file was not found`;
  it.each<[string, Files, string]>([
    [
      'it has no record',
      { [RECORDS]: '{"version":1,"records":[]}' },
      `${ANSWERS} ${LABELS} ${JUDGE}`,
    ],
    [
      'it asks the running program',
      {
        [JUDGE]: judge(
          "await fetch('http://localhost:8000/ask', { method: 'POST' });"
        ),
      },
      NO_ANSWERS,
    ],
    [
      'it starts the program',
      { [JUDGE]: judge("execFileSync('python', ['-m', 'app.ask']);") },
      NO_ANSWERS,
    ],
    [
      'another script is for evals',
      {
        [PACKAGE]:
          '{"scripts":{"judge-ask:eval":"node evals/judge-ask.mts","eval":"make all"}}',
      },
      `"eval" ${PACKAGE} ${PACKAGE}`,
    ],
    [
      'its script runs one more file',
      {
        [PACKAGE]:
          '{"scripts":{"eval":"node evals/judge-ask.mts && python run.py"}}',
        'run.py': '',
      },
      `"eval" ${PACKAGE} ${PACKAGE}`,
    ],
    [
      'there are cases that it does not read',
      { 'evals/ask-cases.json': '[]' },
      'evals/ask-cases.json',
    ],
  ])('leaves the eval in doubt when %s', async (_, files, names) => {
    expect(await evalOf(files)).toBe(`unknown ${names}`);
  });

  it.each([
    ['present', 'from app.ask import ask\n\nassert ask("q") == "a"\n'],
    [
      'unknown',
      'from app.ask import ask\n\nif input():\n    assert ask("q") == "a"\n',
    ],
    [
      'unknown',
      'import subprocess\n\nprint(subprocess.run(["python", "-m", "app.ask"]))\n',
    ],
    [
      'unknown',
      'from pathlib import Path\n\nprint(Path("a.txt").read_text())\n',
    ],
  ])('is %s for a judge in Python with %j', async (state, text) => {
    const own = 'evals/judge_ask.py';
    const files = { [file]: code, [own]: text, [RECORDS]: record(file, own) };
    expect(await plainStateOf(files, file, 'CL-EVAL')).toBe(
      state === 'unknown' ? `unknown ${own}` : state
    );
  });
});
