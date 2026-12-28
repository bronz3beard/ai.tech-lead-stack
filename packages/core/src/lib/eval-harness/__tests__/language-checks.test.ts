import { parseWorkflow } from '../detect-gates';
import { ciFor, evalEvidence } from '../language-checks';
import { CALLS } from './fixtures/language-calls';
import { CASES } from './fixtures/language-cases';
import { type Files, graphOf } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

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
  it('may have one when a test that is run names it', async () => {
    const files = { [test]: 'ask\n', ...ci(BUILDS[name], run) };
    expect(await gate(files)).toBe(`unknown ${WF} ${test}`);
  });
  it('has none when the tests use nothing of it, or there are none', async () => {
    expect(await gate({ [test]: 'x\n', ...ci(run) })).toBe('gap');
    expect(await gate(ci(run))).toBe('gap');
  });
  it('may have one when a step cannot be read', async () => {
    expect(await gate(ci('make all'))).toBe(`unknown ${WF}`);
    expect(await gate({ Jenkinsfile: 'x' })).toBe('unknown Jenkinsfile');
  });
});

describe('a step that may run tests of the language', () => {
  const mayRun = (input: Parameters<typeof ciFor>[0]) => {
    const { unclear, some, whole } = ciFor(input);
    return [...unclear, ...some, ...whole.map((w) => w.workflow.file)];
  };
  const reads = (run: string, { language = 'go', on = 'pull_request' } = {}) =>
    mayRun({
      language,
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
    expect(mayRun({ language: 'go', workflows, otherCi: [] })).toEqual([
      'bad.yml',
    ]);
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
        'rails db:a ',
        'composer test\n',
        '-f pom.xml ',
        '| ',
      ]) {
        const text = part.repeat(1_000_000 / part.length);
        const time = timeOf(() => {
          reads(text, { language });
          reads(`mvn ${text}`, { language });
        });
        expect(time).toBeLessThan(12_000);
      }
  }, 60_000);
});

describe('ciFor', () => {
  /** `all`, `some` or `none` of the tests, or `unclear`. */
  const reads = (language: string, run: string, more = '') => {
    const text = `on: pull_request\njobs:\n  t:\n    steps:\n      - run: ${JSON.stringify(run)}\n${more}`;
    const workflows = [parseWorkflow({ file: WF, text })];
    const ci = ciFor({ language, workflows, otherCi: [] });
    if (ci.unclear.length > 0) return 'unclear';
    if (ci.whole.length > 0) return 'all';
    return ci.some.length > 0 ? 'some' : 'none';
  };

  it.each([
    ['go', 'go test ./...'],
    ['go', 'CGO_ENABLED=1 go test -race -count=1 -timeout 10m ./...'],
    ['go', 'go vet ./... && go test -coverprofile c.out ./...'],
    ['jvm', './gradlew test'],
    ['jvm', './gradlew --no-daemon clean build --stacktrace'],
    ['jvm', 'mvn -B verify'],
    ['jvm', './mvnw -ntp clean test'],
    ['jvm', 'sbt test'],
    ['dotnet', 'dotnet test'],
    ['dotnet', 'dotnet test -c Release --no-build --logger "trx"'],
    ['dotnet', 'dotnet test ./tests/Shop.Tests/Shop.Tests.csproj --no-build'],
    ['dotnet', 'dotnet test src/Shop.sln'],
    [
      'dotnet',
      'dotnet test /p:CollectCoverage=true "/p:CoverletOutputFormat=opencover,lcov" -p:Threshold=80',
    ],
    // The way to leave slow evals out of a pull request.
    ['dotnet', 'dotnet test --filter "kind!=eval"'],
    ['ruby', 'bundle exec rspec'],
    ['ruby', 'bin/rspec --format progress'],
    ['ruby', 'bin/rails test'],
    ['php', 'vendor/bin/phpunit'],
    ['php', './vendor/bin/phpunit --colors=always --testdox'],
    ['php', 'php artisan test --parallel'],
    ['php', 'vendor/bin/phpunit tests'],
    ['php', './vendor/bin/pest ./tests/Unit/ --colors=always'],
    ['rust', 'cargo test'],
    ['rust', 'cargo test --workspace --all-features -- --nocapture'],
    ['rust', 'cargo nextest run --locked'],
    ['swift', 'swift test --parallel'],
    ['dart', 'dart test'],
    ['dart', 'flutter test --coverage'],
    ['dart', 'dart pub run test'],
    ['dart', 'flutter pub run test --coverage'],
    ['rust', 'rustup run stable cargo test'],
    ['elixir', 'mix test --cover'],
    ['elixir', 'mix deps.get\nmix test'],
  ])('%s: %s runs all tests', (language, run) => {
    expect(reads(language, run)).toBe('all');
  });

  it.each([
    // Only some of them.
    ['go', 'go test'],
    ['go', 'go test ./ask'],
    ['go', 'go test -coverpkg ./... ./ask'],
    ['go', 'go test -run TestTotal ./...'],
    ['go', 'go test -skip Ask ./...'],
    ['go', 'go test $FLAGS ./...'],
    ['go', 'GOFLAGS=-run=TestTotal go test ./...'],
    ['go', 'CI=1  GOFLAGS=-run=TestTotal go test ./...'],
    ['jvm', './gradlew build -x test'],
    ['jvm', './gradlew test --tests TotalTest'],
    ['jvm', './gradlew test -PskipAi'],
    ['jvm', 'mvn package -DskipTests'],
    ['jvm', 'mvn test -pl core'],
    ['jvm', 'mvn -fn verify'],
    ['dotnet', 'dotnet test tests/Total.Tests'],
    ['dotnet', 'dotnet test --filter Total'],
    ['dotnet', 'dotnet test a/A.csproj b/B.csproj'],
    ['dotnet', 'dotnet test /p:VSTestTestCaseFilter=Total'],
    ['dotnet', 'dotnet test -p:IsTestProject=false'],
    ['dotnet', 'dotnet test /p:CollectCoverage=true || true'],
    ['ruby', 'bundle exec rspec spec/total_spec.rb'],
    ['ruby', 'bundle exec rspec --tag ~ai'],
    ['php', 'vendor/bin/phpunit --exclude-group=ai'],
    ['php', 'vendor/bin/phpunit --testsuite unit'],
    ['php', 'vendor/bin/phpunit tests/TotalTest.php'],
    ['php', 'vendor/bin/phpunit tests/A tests/B'],
    ['rust', 'cargo test --doc'],
    ['rust', 'cargo test --lib'],
    ['rust', 'cargo test total'],
    ['rust', 'cargo test --workspace --exclude=app'],
    ['swift', 'swift test --skip=AskTests'],
    ['swift', 'swift test --filter Total'],
    ['dart', 'dart test --exclude-tags=ai'],
    ['dart', 'dart test --name=total'],
    ['dart', 'dart pub run test --name=total'],
    ['dart', 'dart pub run test:test'],
    ['rust', 'rustup run stable cargo test --lib'],
    ['dart', 'dart test test/total_test.dart'],
    ['elixir', 'mix test --exclude=ai'],
    ['elixir', 'mix test --stale'],
    // None of them.
    ['go', 'go test -list=. ./...'],
    ['go', 'go test -c ./...'],
    ['dotnet', 'dotnet test --list-tests'],
    ['ruby', 'bundle exec rspec --dry-run'],
    ['rust', 'cargo test --no-run'],
    ['rust', 'cargo nextest list'],
    // What they run is written elsewhere.
    ['ruby', 'bundle exec rake test'],
    ['php', 'composer test'],
    ['swift', 'xcodebuild -scheme App test'],
    // The step may pass when they fail, or does not run where it seems to.
    ['go', 'go test ./... || true'],
    ['go', 'go test ./... | tee log'],
    ['go', 'set +e\ngo test ./...\necho done'],
    ['go', 'cd svc && go test ./...'],
  ])('%s: %s is no proof', (language, run) => {
    expect(reads(language, run)).toBe('some');
  });

  it('does not count a step that may not run', () => {
    const run = 'go test ./...';
    for (const line of ['if: false', 'continue-on-error: true', 'shell: cmd'])
      expect(reads('go', run, `        ${line}\n`)).not.toBe('all');
  });
  it('tells a command nobody knows from one that runs no test', () => {
    expect(reads('go', 'make all')).toBe('unclear');
    const inCondition = 'if [ "$E" = push ]; then\n  go test ./...\nfi';
    expect(reads('go', inCondition)).toBe('unclear');
    expect(reads('go', 'cargo test')).toBe('none');
    expect(reads('lua', 'go test ./...')).toBe('unclear');
  });
  it.each([
    ['dart', 'flutter pub get', 'none'],
    ['dart', 'dart pub global activate coverage', 'none'],
    ['dart', 'dart pub run build_runner build', 'unclear'],
    ['dart', 'dart pub global run melos test', 'unclear'],
    ['rust', 'rustup component add clippy', 'none'],
    ['rust', 'rustup toolchain install stable', 'none'],
    ['rust', 'rustup run stable cargo clippy', 'none'],
    ['rust', 'rustup run stable just check', 'unclear'],
    ['dotnet', 'dotnet tool restore', 'none'],
    ['dotnet', 'dotnet tool run cake', 'unclear'],
  ])('%s: a manager that also runs programs: %s', (language, run, want) => {
    expect(reads(language, run)).toBe(want);
  });
  it('keeps the folder of the step, and which files the tool takes', () => {
    const text =
      'on: pull_request\njobs:\n  t:\n    defaults:\n      run:\n        working-directory: ./svc\n    steps:\n      - run: bundle exec rspec\n';
    const workflows = [parseWorkflow({ file: WF, text })];
    const [run] = ciFor({ language: 'ruby', workflows, otherCi: [] }).whole;
    expect([run.workflow.file, run.dir]).toEqual([WF, 'svc']);
    expect(run.takes.test('spec/a/ask_spec.rb')).toBe(true);
    // Rails' own test tool runs this one, RSpec does not.
    expect(run.takes.test('test/ask_test.rb')).toBe(false);
  });
  it('stays fast on a hostile 1 MB step', () => {
    for (const part of ['-v ', '-count ', './... ', 'a=b ', '--', '-='])
      for (const start of ['', 'go test ', 'mvn ', 'vendor/bin/phpunit ']) {
        const run = start + part.repeat(1_000_000 / part.length);
        const language = start === 'mvn ' ? 'jvm' : 'go';
        expect(timeOf(() => reads(language, run))).toBeLessThan(8_000);
      }
  }, 60_000);
});

describe('a pull request that does not start the tests', () => {
  /** The call, its repository, the command, and what may run it. */
  const repos: [string, Files, string, string][] = [
    [
      'src/ask.ts',
      {
        'src/ask.ts': `import { writeFile } from 'node:fs/promises';\nimport { generateText } from 'ai';\nexport async function ask(model: never) {\n  const { text } = await generateText({ model, prompt: 'x' });\n  await writeFile('a.txt', text);\n}\n`,
        'src/ask.test.ts': `import { ask } from './ask';\nit('asks', () => ask);\n`,
        'package.json': '{"scripts":{"test":"jest"}}',
      },
      'npm test',
      `${WF} src/ask.test.ts`,
    ],
    [
      'app/ask.py',
      {
        'app/ask.py': `import anthropic\ndef ask():\n    r = anthropic.Anthropic().messages.create(model="m")\n    open("a.txt", "w").write(r)\n`,
        'tests/test_ask.py': `from app.ask import ask\ndef test_ask():\n    ask()\n`,
      },
      'pytest',
      WF,
    ],
  ];
  const onlyFor = (trigger: string, run: string) => ({
    [WF]: `on:\n  pull_request: ${trigger}\njobs:\n  t:\n    steps:\n      - run: ${run}\n`,
  });
  it.each(repos)('is no tick for %s', async (file, files, run, evidence) => {
    const gate = (trigger: string) =>
      stateOf({ ...files, ...onlyFor(trigger, run) }, file, 'CL-GATE');
    expect(await gate('{ branches: [main] }')).toBe('present');
    expect(await gate("{ paths: ['src/**', 'app/**'] }")).toBe('present');
    expect(await gate('{ types: [labeled] }')).toBe(`unknown ${evidence}`);
    expect(await gate('{ types: [closed] }')).not.toBe('present');
    expect(await gate("{ paths: ['docs/**'] }")).not.toBe('present');
  });
  it('is a gap for TypeScript when it never starts them', async () => {
    const [file, files, run] = repos[0];
    const closed = onlyFor('{ types: [closed] }', run);
    expect(await stateOf({ ...files, ...closed }, file, 'CL-GATE')).toBe('gap');
  });
});

describe('a test file with a name of its own', () => {
  it('counts by what is in it', async () => {
    const c = CASES['C#'];
    const files = {
      [c.file]: c.code,
      'Shop.Checks/AskShould.cs':
        'class AskShould { [Fact] void A() { Shop.Ask.Go(fake, "q"); } }\n',
      ...ci('dotnet test'),
    };
    expect(await stateOf(files, c.file, 'CL-GATE')).toBe('present');
  });
});

describe.each(Object.entries(CASES))('a run of the script: %s', (_, c) => {
  const [test, text] = c.test;
  const repo = { ...c.project, [c.file]: c.code, ...ci(c.run) };
  it('reads the tests and the project files of the language', async () => {
    const files = { ...repo, [test]: text };
    expect(await stateOf(files, c.file, 'CL-GATE')).toBe('present');
    expect(await stateOf(files, c.file, 'CL-TEST')).toBe('present');
    expect(await stateOf(repo, c.file, 'CL-GATE')).toBe('gap');
    const evals = { ...repo, [c.eval[0]]: c.eval[1] };
    expect(await stateOf(evals, c.file, 'CL-EVAL')).toBe('present');
  });
  it('names a test that is too long to read', async () => {
    const files = { ...repo, [test]: `${text}${'\n'.repeat(1_100_000)}` };
    expect(await stateOf(files, c.file, 'CL-GATE')).toBe(
      `unknown ${WF} ${test}`
    );
  });
});

describe('a run of the script with other files', () => {
  const { file, code, project, test, run } = CASES.Go;
  const repo = { ...project, [file]: code, [test[0]]: test[1] };
  it('sees a test in TypeScript that calls the running program', async () => {
    const files = {
      ...project,
      [file]: code,
      'e2e/a.test.ts': "it('a', () => fetch('http://localhost:8080/v1'));\n",
      ...ci('npx vitest run'),
    };
    expect(await stateOf(files, file, 'CL-GATE')).toBe(
      `unknown ${WF} e2e/a.test.ts`
    );
  });
  it('gives no tick when a project file is too long to read', async () => {
    const long = ' '.repeat(1_100_000);
    const files = { ...repo, 'x/go.mod': long, ...ci(run) };
    expect(await stateOf(files, file, 'CL-GATE')).toMatch(/^unknown/);
    const graph = await graphOf(files);
    expect(graph.couldNotSee.join()).toContain('x/go.mod: not read');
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
    'scripts/evaluate.py',
    'src/Evaluator.java',
    'promptfooconfig.yaml',
  ])('takes %s for a possible eval', (file) => {
    expect(inFiles(file)).toEqual([file]);
  });
  it.each([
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
  it('takes one that is not written yet for none', () => {
    const go = (line: string) =>
      inText(
        'evals/ask_test.go',
        `func TestAsk(t *testing.T) {\n\t${line}\n}\n`
      );
    expect(go('t.Fatal("Not written yet")')).toEqual([]);
    expect(go('ask("q")')).toEqual(['evals/ask_test.go']);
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
      const text = part.repeat(1_000_000 / part.length) + 'ragas';
      expect(timeOf(() => inText('a.rb', text))).toBeLessThan(8_000);
    }
    const names = ['E'.repeat(1_000_000), 'a/'.repeat(500_000)];
    expect(timeOf(() => inFiles(...names))).toBeLessThan(8_000);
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
