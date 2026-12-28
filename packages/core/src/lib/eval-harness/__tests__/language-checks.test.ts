import { evalEvidence } from '../language-checks';
import { CALLS } from './fixtures/language-calls';
import { type Files, graphOf } from './fixtures/graph-of';

/** What the report says about one check of the call in `file`, and the files
 * it names when it cannot tell. */
async function stateOf(files: Files, file: string, requirement: string) {
  const g = await graphOf(files);
  const t = g.touchpoints.find((x) => x.file === file);
  if (!t) throw new Error(`no touchpoint in ${file}`);
  if (
    g.gaps.some((x) => x.touchpointId === t.id && x.requirement === requirement)
  )
    return 'gap';
  if (t.present.includes(requirement)) return 'present';
  if (!t.unknown.includes(`control:${requirement}`)) return 'not listed';
  const notes = g.notes.filter(
    (n) => n.touchpointId === t.id && n.rung === requirement
  );
  return ['unknown', ...notes.flatMap((n) => n.evidence)].join(' ');
}

describe.each(CALLS)('%s', (_name, file, code) => {
  const repo = { [file]: code };
  it('has no eval, and may have one once a file is named so', async () => {
    expect(await stateOf(repo, file, 'CL-EVAL')).toBe('gap');
    const more = { ...repo, 'evals/ask.json': '[]' };
    expect(await stateOf(more, file, 'CL-EVAL')).toBe('unknown evals/ask.json');
  });
  it('has no measured judge, and may have one once a file holds the measure', async () => {
    expect(await stateOf(repo, file, 'CL-JUDGE')).toBe('gap');
    const measure = '.ai/judge-calibration.json';
    const more = { ...repo, [measure]: '{"version":1,"records":[]}' };
    expect(await stateOf(more, file, 'CL-JUDGE')).toBe(`unknown ${measure}`);
    // One that cannot be read may hold it too.
    expect(await stateOf({ ...repo, [measure]: '{' }, file, 'CL-JUDGE')).toBe(
      `unknown ${measure}`
    );
  });
  it('has no test on pull requests', async () => {
    expect(await stateOf(repo, file, 'CL-GATE')).toBe(
      file.endsWith('.py') ? 'gap' : 'not listed'
    );
  });
});

describe('evalEvidence', () => {
  const inFiles = (...files: string[]) => evalEvidence({ files, texts: [] });
  const inText = (file: string, text: string) =>
    evalEvidence({ files: [file], texts: [{ file, text }] });

  it.each([
    'evals/a.json',
    'svc/eval_prompt.py',
    'src/test/java/AnswerEval.java',
    'src/test/java/EvalTest.java',
    'tests/Evals/Ask.cs',
    'run-evals.sh',
    'ask.eval.ts',
    'evaluation/run.py',
    'promptfooconfig.yaml',
  ])('takes %s for a possible eval', (file) => {
    expect(inFiles(file)).toEqual([file]);
  });
  it.each([
    'expr/evaluate.go',
    'src/Evaluator.java',
    'app/retrieval.py',
    'src/medieval.rs',
    // What the toolbox itself puts into a project: text for an agent.
    '.agents/workflows/eval-harness.md',
    '.claude/commands/tls/eval-harness.md',
    '.ai/skills/eval-harness.md',
  ])('does not take %s for one', (file) => {
    expect(inFiles(file)).toEqual([]);
  });
  it('knows the tools that run evals, but not from a comment', () => {
    expect(inText('ask_check.py', 'from deepeval import evaluate\n')).toEqual([
      'ask_check.py',
    ]);
    expect(inText('ask.go', 'exec.Command("promptfoo", "eval")\n')).toEqual([
      'ask.go',
    ]);
    expect(inText('ask.go', '// TODO: try promptfoo one day\n')).toEqual([]);
    expect(inText('ask.rb', '# ragas looks nice\n')).toEqual([]);
  });
  it('stays fast on hostile 1 MB files', () => {
    for (const part of [
      '\n',
      ' ',
      'a',
      '"',
      "'",
      '/',
      'E',
      'Ev',
      '# ragas "',
    ]) {
      const started = Date.now();
      inText('a.rb', part.repeat(1_000_000 / part.length) + 'ragas');
      expect(Date.now() - started).toBeLessThan(2_000);
    }
    const started = Date.now();
    inFiles('E'.repeat(1_000_000), 'a/'.repeat(500_000));
    expect(Date.now() - started).toBeLessThan(2_000);
  }, 30_000);
});

describe('an eval outside the code', () => {
  const [, file, code] = CALLS[1];
  it.each<[string, Files]>([
    [
      'package.json',
      { 'package.json': '{"scripts":{"eval":"node a.js"}}', 'a.js': '' },
    ],
    [
      '.github/workflows/ci.yml',
      {
        '.github/workflows/ci.yml':
          'on: push\njobs:\n  t:\n    steps:\n      - run: npx promptfoo eval\n',
      },
    ],
    ['web/a.ts', { 'web/a.ts': "import { evalite } from 'evalite';\n" }],
  ])('is not missed in %s', async (where, files) => {
    expect(await stateOf({ [file]: code, ...files }, file, 'CL-EVAL')).toBe(
      `unknown ${where}`
    );
  });
});
