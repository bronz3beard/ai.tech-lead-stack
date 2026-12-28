import { parseWorkflow } from '../detect-gates';
import { evalEvidence, mayRunTests } from '../language-checks';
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

const WF = '.github/workflows/ci.yml';
const ci = (...runs: string[]) => ({
  [WF]: `on: pull_request\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@v5\n${runs
    .map((r) => `      - run: ${JSON.stringify(r)}\n`)
    .join('')}`,
});
/** A step that runs no tests, per language. */
const BUILDS: Record<string, string> = {
  Go: 'go build ./...',
  Java: './gradlew --no-daemon assemble',
  Kotlin: 'mvn -B clean compile',
  'C#': 'dotnet build -c Release',
  Ruby: 'bundle exec rubocop',
  PHP: 'composer install --no-interaction',
  Rust: 'cargo clippy --all-targets',
};

describe.each(CALLS)('%s', (name, file, code, test, run) => {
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
  if (name === 'Python') {
    // Its own rule follows the imports: see python-gaps.test.ts.
    it('has no test on pull requests', async () => {
      expect(await stateOf(repo, file, 'CL-GATE')).toBe('gap');
    });
    return;
  }
  const gate = (files: Files) =>
    stateOf({ ...repo, ...files }, file, 'CL-GATE');
  it('has no test on pull requests: no CI, or one that only builds', async () => {
    expect(await gate({})).toBe('gap');
    expect(await gate({ [test]: 'x\n', ...ci(BUILDS[name]) })).toBe('gap');
  });
  it('may have one when a pull request runs the tests of the language', async () => {
    const files = { [test]: 'x\n', ...ci(BUILDS[name], run) };
    expect(await gate(files)).toBe(`unknown ${WF}`);
  });
  it('has none when there is no test file to run', async () => {
    // Rust keeps tests inside the code file.
    const want = name === 'Rust' ? `unknown ${WF}` : 'gap';
    expect(await gate(ci(run))).toBe(want);
  });
  it('may have one when a step cannot be read', async () => {
    expect(await gate(ci('make all'))).toBe(`unknown ${WF}`);
    expect(await gate({ Jenkinsfile: 'x' })).toBe('unknown Jenkinsfile');
  });
});

describe('mayRunTests', () => {
  const reads = (run: string, { language = 'go', on = 'pull_request' } = {}) =>
    mayRunTests({
      language,
      hasTests: true,
      workflows: [
        parseWorkflow({
          file: WF,
          text: `on: ${on}\njobs:\n  t:\n    steps:\n      - run: ${JSON.stringify(run)}\n`,
        }),
      ],
      otherCi: [],
    }).length > 0;

  it.each([
    'go vet ./... && go build ./...',
    'CGO_ENABLED=0 go build -o app .',
    'sudo apt-get install -y jq',
    'cat notes.txt | grep x | sort',
    'echo "go test ./..."',
    '# go test ./...',
    // The tests of another language.
    'pytest -q',
    'cargo test',
    'npx vitest run',
  ])('%s runs no Go test', (run) => {
    expect(reads(run)).toBe(false);
  });
  it.each([
    'go test ./...',
    'cd svc && go test ./...',
    'cat ci.sh | bash',
    'curl -s https://x.dev/t.sh | sh',
    'echo $(go test ./...)',
    'bash ci.sh',
    'go run ./cmd/check',
    'go generate ./...',
    'npm test',
    'cat <<EOF\nx\nEOF',
    // These test a running program, in whatever language it is.
    'npx playwright test',
    'npx cypress run',
  ])('%s may run one', (run) => {
    expect(reads(run)).toBe(true);
  });
  it('looks at every trigger of a pull request, and at no other', () => {
    expect(reads('go test ./...', { on: 'push' })).toBe(false);
    expect(reads('echo', { on: 'pull_request_target' })).toBe(true);
    const workflows = [{ file: 'bad.yml', error: 'x' }];
    expect(
      mayRunTests({ language: 'go', hasTests: true, workflows, otherCi: [] })
    ).toEqual(['bad.yml']);
  });
  it('stays fast on a hostile 1 MB step', () => {
    for (const language of ['go', 'jvm', 'php', 'ruby'])
      for (const part of [
        '\n',
        ' ',
        '"',
        "'",
        'a=b ',
        'mvn ',
        'mvn -a ',
        '-a ',
        'bundle exec ',
        '| ',
      ]) {
        const started = Date.now();
        reads(part.repeat(1_000_000 / part.length), { language });
        reads(`mvn ${part.repeat(1_000_000 / part.length)}`, { language });
        expect(Date.now() - started).toBeLessThan(4_000);
      }
  }, 60_000);
});

describe('a test file with a name of its own', () => {
  it('counts by what is in it', async () => {
    const [, file, code] = CALLS.find(([name]) => name === 'C#')!;
    const files = {
      [file]: code,
      'Shop.Tests/AskShould.cs': 'class AskShould { [Fact] void A() {} }\n',
      ...ci('dotnet test'),
    };
    expect(await stateOf(files, file, 'CL-GATE')).toBe(`unknown ${WF}`);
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
