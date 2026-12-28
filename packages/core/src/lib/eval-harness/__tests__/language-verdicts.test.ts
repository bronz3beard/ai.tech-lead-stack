import { languageVerdicts } from '../language-verdicts';
import { DETECTOR_LIMITS } from '../report';
import { CASES } from './fixtures/language-cases';
import { SKIPPED_EVAL } from './fixtures/skipped-tests';
import { ciText, verdictsOf, WF } from './fixtures/verdicts-of';

describe.each(Object.entries(CASES))('%s', (_, c) => {
  const [test, text] = c.test;
  const repo = { ...c.project, [c.file]: c.code };
  const withTest = { ...repo, [test]: text };
  const judge = (files: Record<string, string>, ...runs: string[]) =>
    verdictsOf({ files, file: c.file, ci: ciText(runs) });

  it('confirms a test that pull requests run, and names both files', () => {
    expect(judge(withTest, c.run)).toMatchObject({
      'CL-TEST': `present ${test}`,
      'CL-GATE': `present ${WF} ${test}`,
    });
  });
  it('finds a test that no pull request runs', () => {
    expect(judge(withTest, 'echo hi')).toMatchObject({
      'CL-TEST': `present ${test}`,
      'CL-GATE': `absent ${test}`,
    });
  });
  it('finds no test at all', () => {
    const got = judge(repo, c.run);
    expect(got['CL-GATE']).toBe('absent');
    expect(got).not.toHaveProperty('CL-TEST');
  });
  it('gives no tick for a test of something else', () => {
    const got = judge({ ...repo, [test]: c.otherTest }, c.run);
    expect(got['CL-GATE']).not.toMatch(/^present/);
    expect(got).not.toHaveProperty('CL-TEST');
  });
  it('cannot tell when only some tests run, or the step may not fail', () => {
    for (const run of ['make all', `${c.run} || true`, `cd x && ${c.run}`])
      expect(judge(withTest, run)['CL-GATE']).toBe(`unknown ${WF} ${test}`);
  });
  it('cannot tell when a test may be in a file that was not read', () => {
    const unread = [test.replace(/(?=\.\w+$)/, '2')];
    const got = verdictsOf({
      files: repo,
      file: c.file,
      ci: ciText([c.run]),
      unread,
    });
    expect(got['CL-GATE']).toBe(`unknown ${WF} ${unread[0]}`);
  });
});

describe.each(Object.entries(CASES))('an eval: %s', (_, c) => {
  const [file, text] = c.eval;
  const judge = (files: Record<string, string>) =>
    verdictsOf({
      files: { ...c.project, [c.file]: c.code, ...files },
      file: c.file,
    })['CL-EVAL'];
  /** The same eval, of something else. */
  const other = text.replace(/ask/gi, (m) => (m === 'Ask' ? 'Total' : 'total'));

  it('is confirmed when it runs the call', () => {
    expect(judge({ [file]: text })).toBe(`present ${file}`);
  });
  it('is missing when there is none, or only one of something else', () => {
    expect(judge({})).toBe('absent');
    expect(judge({ [file]: other })).toBe(`absent ${file}`);
  });
  it('may be in a file of cases, or in another language', () => {
    for (const f of ['evals/ask.json', 'tools/eval_flags.py'])
      expect(judge({ [f]: '[]' })).toBe(`unknown ${f}`);
  });
  it('is not in those once there is a program that runs evals', () => {
    const files = {
      [file]: other,
      'evals/total.json': '[]',
      'tools/eval_flags.py': 'print("flags")\n',
    };
    expect(judge(files)).toBe(`absent ${file}`);
    // Unless they name the call, or the tool that runs them.
    for (const f of ['evals/ask.json', 'promptfooconfig.yaml'])
      expect(judge({ ...files, [f]: '[]' })).toBe(`unknown ${f}`);
    const py = { 'tools/eval_flags.py': 'run("http://localhost:1/")\n' };
    expect(judge({ ...files, ...py })).toBe('unknown tools/eval_flags.py');
  });
});

it('is no eval when an evaluation page of the product uses it', () => {
  const c = CASES.Ruby;
  const files = {
    [c.file]: c.code,
    'lib/eval.rb':
      'require_relative "ask"\nclass Checker\n  def go = Asker.new.ask(c, "q")\nend\nChecker.new.go\n',
    'app/evaluation_page.rb':
      'require_relative "../lib/eval"\nChecker.new.go\n',
  };
  expect(verdictsOf({ files, file: c.file })['CL-EVAL']).toBe(
    'unknown app/evaluation_page.rb: it is perhaps no eval lib/eval.rb: it is perhaps no eval'
  );
});
it('may be a script that reads its arguments', () => {
  const c = CASES.PHP;
  const text = `${c.eval[1]}$name = $_SERVER["argv"][1];\n`;
  const files = { ...c.project, [c.file]: c.code, [c.eval[0]]: text };
  expect(verdictsOf({ files, file: c.file })['CL-EVAL']).toBe(
    `present ${c.eval[0]}`
  );
});

it('says only what it knows of a prompt or a language it has no rules for', () => {
  const place = { id: 'x', line: 1 } as const;
  const verdicts = languageVerdicts({
    touchpoints: [
      { ...place, file: 'a.go', class: 'prompt' },
      { ...place, file: 'a.lua', class: 'text-generation' },
    ],
    texts: ['a.go', 'a.lua'].map((file) => ({ file, text: 'x' })),
    evals: [],
    workflows: [],
    otherCi: [],
  });
  expect(verdicts).toEqual([
    { touchpointId: 'x', rung: 'CL-EVAL', state: 'absent', evidence: [] },
  ]);
});

/** The steps of the workflows that GitHub, Rails and Laravel offer to start
 * from, with the files they go with. */
describe('a workflow that people start from', () => {
  const setup = '      - uses: actions/checkout@v4\n';
  const workflow = (...steps: string[]) =>
    `name: CI\non:\n  push:\n    branches: [ "main" ]\n  pull_request:\n    branches: [ "main" ]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${setup}${steps
      .map((run) => `      - name: A step\n        run: ${run}\n`)
      .join('')}`;
  const SOLUTION = {
    'Shop.sln':
      'Project("{FAE0}") = "Shop", "src\\\\Shop\\\\Shop.csproj", "{1}"\nProject("{FAE0}") = "Tests", "tests\\\\Tests.csproj", "{2}"\n',
    'src/Shop/Shop.csproj': '<Project/>',
    'tests/Tests.csproj': '<Project/>',
  };
  const umbrella = (c: (typeof CASES)[string]) => ({
    'mix.exs':
      'defmodule Shop.Umbrella do\n  def project, do: [apps_path: "apps"]\nend\n',
    'apps/shop/mix.exs': 'defmodule Shop.MixProject do\nend\n',
    [`apps/shop/${c.file}`]: c.code,
    [`apps/shop/${c.test[0]}`]: c.test[1],
  });
  const composer = (test: string | string[]) => ({
    'composer.json': JSON.stringify({ scripts: { test } }),
  });
  it.each<[string, string, string[], Record<string, string>?]>([
    ['go.yml', 'Go', ['go build -v ./...', 'go test -v ./...']],
    ['gradle.yml', 'Kotlin', ['./gradlew build']],
    [
      'maven.yml',
      'Java',
      ['mvn -B package --file pom.xml'],
      { 'pom.xml': '<project/>' },
    ],
    [
      'dotnet.yml',
      'C#',
      [
        'dotnet restore',
        'dotnet build --no-restore',
        'dotnet test --no-build --verbosity normal',
      ],
    ],
    ['dotnet test with its solution', 'C#', ['dotnet test Shop.sln'], SOLUTION],
    [
      'dotnet test with coverage',
      'C#',
      ['dotnet test --collect:"XPlat Code Coverage"'],
    ],
    ['rust.yml', 'Rust', ['cargo build --verbose', 'cargo test --verbose']],
    ['swift.yml', 'Swift', ['swift build -v', 'swift test -v']],
    ['dart.yml', 'Dart', ['dart pub get', 'dart analyze', 'dart test']],
    ['elixir.yml', 'Elixir', ['mix deps.get', 'mix test']],
    ['laravel.yml', 'PHP', ['php artisan key:generate', 'php artisan test']],
    [
      'php.yml',
      'PHP',
      ['composer validate --strict', 'composer run-script test'],
      composer('vendor/bin/phpunit'),
    ],
    [
      'composer test of Laravel',
      'PHP',
      ['composer test'],
      composer(['@php artisan config:clear --ansi', '@php artisan test']),
    ],
  ])('%s ticks', (_, name, steps, more = {}) => {
    const c = CASES[name];
    const files = {
      ...c.project,
      [c.file]: c.code,
      [c.test[0]]: c.test[1],
      ...more,
    };
    const got = verdictsOf({ files, file: c.file, ci: workflow(...steps) });
    expect(got['CL-GATE']).toBe(`present ${WF} ${c.test[0]}`);
  });
  it('stays fast when many steps run a long script', () => {
    const c = CASES.PHP;
    const started = process.cpuUsage();
    const got = verdictsOf({
      files: {
        ...c.project,
        [c.file]: c.code,
        [c.test[0]]: c.test[1],
        ...composer(Array(100_000).fill('phpunit')),
      },
      file: c.file,
      ci: workflow(...Array(2_000).fill('composer test')),
    });
    const { user, system } = process.cpuUsage(started);
    expect(got['CL-GATE']).toMatch(/^unknown/);
    expect((user + system) / 1000).toBeLessThan(12_000);
  }, 60_000);
  it.each(['test', 'test test:system'])(
    'ci.yml of Rails ticks: %s',
    (tasks) => {
      const files = {
        'app/services/asker.rb': CASES.Ruby.code,
        'test/services/asker_test.rb':
          'require "test_helper"\nclass AskerTest < ActiveSupport::TestCase\n  test "asks" do\n    Asker.new.ask(fake, "q")\n  end\nend\n',
      };
      const got = verdictsOf({
        files,
        file: 'app/services/asker.rb',
        ci: workflow(
          'bin/brakeman --no-pager',
          `bin/rails db:test:prepare ${tasks}`
        ),
      });
      expect(got['CL-GATE']).toBe(`present ${WF} test/services/asker_test.rb`);
    }
  );
  it('mix test ticks at the root of an umbrella', () => {
    const c = CASES.Elixir;
    const files = umbrella(c);
    const at = (more: Record<string, string>) =>
      verdictsOf({
        files: { ...files, ...more },
        file: `apps/shop/${c.file}`,
        ci: workflow('mix deps.get', 'mix test'),
      })['CL-GATE'];
    expect(at({})).toBe(`present ${WF} apps/shop/${c.test[0]}`);
    // Without the setting it is another project in a folder below.
    expect(at({ 'mix.exs': 'defmodule Shop.MixProject do\nend\n' })).toMatch(
      /^unknown/
    );
  });
  it('a class of Kotest holds tests', () => {
    const c = CASES.Kotlin;
    const gate = (test: string) =>
      verdictsOf({
        files: {
          [c.file]: c.code,
          [c.test[0]]:
            `package shop\nimport io.kotest.core.spec.style.FunSpec\nclass AskTest : FunSpec({\n  ${test}\n})\n`,
        },
        file: c.file,
        ci: workflow('./gradlew build'),
      })['CL-GATE'];
    expect(gate('test("asks") { ask(fake, "q") }')).toBe(
      `present ${WF} ${c.test[0]}`
    );
    expect(gate('beforeSpec { ask(fake, "q") }')).toMatch(/^unknown/);
  });
  it('is no tick when the words mean something else', () => {
    const gate = (name: string, run: string, more: Record<string, string>) => {
      const c = CASES[name];
      const files = {
        ...c.project,
        [c.file]: c.code,
        [c.test[0]]: c.test[1],
        ...more,
      };
      return verdictsOf({ files, file: c.file, ci: workflow(run) })['CL-GATE'];
    };
    for (const [name, run, more] of [
      ['Java', 'mvn -B package --file other/pom.xml', {}],
      [
        'C#',
        'dotnet test Other.sln',
        {
          ...SOLUTION,
          'Other.sln':
            'Project("{FAE0}") = "Shop", "src\\\\Shop\\\\Shop.csproj", "{1}"\n',
        },
      ],
      ['C#', 'dotnet test sub/Shop.sln', SOLUTION],
      ['C#', 'dotnet test --filter:Total', {}],
      ['PHP', 'composer test', composer('vendor/bin/phpunit --group fast')],
      ['PHP', 'composer test', composer('phpstan analyse')],
      ['PHP', 'composer test', { 'composer.json': '{' }],
      ['PHP', 'composer test', composer('vendor/bin/phpunit; echo done')],
      ['PHP', 'A=b composer test', composer('vendor/bin/phpunit')],
      ['PHP', 'composer test -- --group fast', composer('vendor/bin/phpunit')],
    ] as [string, string, Record<string, string>][])
      expect([run, gate(name, run, more)]).toEqual([
        run,
        expect.stringMatching(/^(?:unknown|absent)/),
      ]);
    // What the Rakefile makes of it is not read.
    expect(gate('Ruby', 'bundle exec rake', {})).toMatch(/^unknown/);
  });
});

/** Each case is a row of the report's detector-limits table. */
it('gives no tick to a test or an eval of other code in the file of the call', () => {
  const { file, code, test, otherTest, project, run } = CASES.Go;
  const files = {
    ...project,
    [file]: `${code}func Total(n int) int { return n }\n`,
    [test[0]]: otherTest,
    'evals/main.go':
      'package main\nimport "example.com/x/ask"\nfunc main() { ask.Total(1) }\n',
  };
  const got = verdictsOf({ files, file, ci: ciText([run]) });
  expect(got).not.toHaveProperty('CL-TEST');
  expect(got['CL-GATE']).toBe(`unknown ${WF} ${test[0]}`);
  expect(got['CL-EVAL']).toBe('unknown evals/main.go');
});

describe('known limits', () => {
  const go = CASES.Go;
  const [test, text] = go.test;
  it.each<[string, string, Record<string, string>, string, string[]?]>([
    [
      'a test through a helper that looks like the product',
      'CL-GATE',
      {
        'e2e/e_test.go':
          'package e2e\nfunc TestA(t *testing.T) { start.Up() }\n',
        'internal/start/up.go':
          'package start\nfunc Up() { exec.Command("./bin/server").Run() }\n',
      },
      'absent',
    ],
    [
      'an eval under another name',
      'CL-EVAL',
      { 'quality/main.go': go.eval[1] },
      'absent',
    ],
    [
      'a worker of the product named eval',
      'CL-EVAL',
      {
        'cmd/eval-worker/main.go':
          'package main\nimport "example.com/x/ask"\nfunc main() { for range jobs { store.Save(ask.Ask(c, "q")) } }\n',
      },
      'present cmd/eval-worker/main.go',
    ],
    [
      'an eval that a mark switches off',
      'CL-EVAL',
      SKIPPED_EVAL,
      'present evals/ask_test.go',
    ],
    [
      'a function of a library that may end the test',
      'CL-GATE',
      {
        [test]:
          'package ask\n\nimport "example.org/keys"\n\nfunc TestAsk(t *testing.T) { keys.Need(t); Ask(fake, "q") }\n',
      },
      `unknown ${WF} ${test}`,
    ],
    [
      'a way out before the call',
      'CL-GATE',
      { [test]: text.replace('{ Ask', '{ if key == "" { return }; Ask') },
      `unknown ${WF} ${test}`,
    ],
    [
      'a target of make',
      'CL-GATE',
      { [test]: text },
      `unknown ${WF} ${test}`,
      ['make test'],
    ],
  ])('%s', (_, rung, files, want, runs = [go.run]) => {
    const all = { ...go.project, [go.file]: go.code, ...files };
    const got = verdictsOf({ files: all, file: go.file, ci: ciText(runs) });
    expect(got[rung]).toBe(want);
  });
  it('a Maven parent from a registry', () => {
    const c = CASES.Kotlin;
    const files = {
      [c.file]: c.code,
      [c.test[0]]: c.test[1],
      'pom.xml': '<parent><artifactId>company-parent</artifactId></parent>',
    };
    expect(
      verdictsOf({ files, file: c.file, ci: ciText([c.run]) })['CL-GATE']
    ).toMatch(/^present/);
  });
  it('a base branch with another name', () => {
    const got = verdictsOf({
      files: { ...go.project, [go.file]: go.code, [test]: text },
      file: go.file,
      ci: ciText([go.run], '{ pull_request: { branches: [stable] } }'),
    });
    expect(got['CL-GATE']).toBe(`unknown ${WF} ${test}`);
  });
  it('are in the table of the report', () => {
    expect(DETECTOR_LIMITS.map(([detector]) => detector)).toEqual(
      expect.arrayContaining([
        'Checks in other languages',
        'Evals in other languages',
      ])
    );
    const row = DETECTOR_LIMITS.find((r) => r[0].startsWith('Checks in'));
    expect(row?.[1]).toContain('a condition or a way out before the call');
    expect(row?.[2]).toContain('a function of a library that ends a test');
  });
});

it.each(['PHP', 'Ruby'])('stays fast on a long word in an eval: %s', (l) => {
  const c = CASES[l];
  const [file, text] = c.eval;
  const word = `$x = ${'a'.repeat(200_000)};`;
  const started = process.threadCpuUsage();
  const got = verdictsOf({
    files: { ...c.project, [c.file]: c.code, [file]: `${text}\n${word}\n` },
    file: c.file,
  });
  const { user, system } = process.threadCpuUsage(started);
  expect(got['CL-EVAL']).toBe(`present ${file}`);
  expect((user + system) / 1_000).toBeLessThan(4_000);
});

it('stays fast on hostile 1 MB files', () => {
  const parts: Record<string, string[]> = {
    Go: ['//go:build ', 'skip ', '"http://x" ', '{', '\n'],
    Java: [
      'abstract ',
      'class a ',
      '@a.',
      '@Test ',
      'get(',
      ' ',
      `@${'Spring'.repeat(160_000)}`,
    ],
    'C#': ['"kind" ', '[Fact', 'Process '],
    Kotlin: [': FunSpec(', ': FunSpec({ a(', 'enabled '],
    Ruby: [
      'puts ',
      'a.b ',
      ' ',
      '\n',
      ', ',
      'fit "a" do\n',
      'require "a"\n',
      'filter_run_when_matching :a\n',
    ],
    Rust: ['#[', '#[test', '#[test]\n', '#[test]fn a(){', '#[cfg(', 'fn '],
  };
  // What is read around a call of Rust, and in the tests next to it.
  const method =
    'use async_openai::Client;\nimpl Asker {\n  fn ask(&self) { c.responses().create(r); }\n}\n';
  const inFile = (own: string, tests: string) => ({
    'src/ask.rs': `${own}\n${method}#[cfg(test)]\nmod t {\n  #[test]\n  fn a() { ${tests} }\n}\n`,
  });
  const slow: string[] = [];
  for (const part of [
    'impl ',
    'impl<A<',
    'fn a ',
    'let a ',
    'Asker(',
    'a.',
    '.ask',
  ])
    for (const files of [
      inFile(part.repeat(1_000_000 / part.length), ''),
      inFile('', part.repeat(1_000_000 / part.length)),
    ]) {
      const started = process.cpuUsage();
      verdictsOf({
        files: { ...CASES.Rust.project, ...files },
        file: 'src/ask.rs',
        ci: ciText(['cargo test']),
      });
      const { user, system } = process.cpuUsage(started);
      const ms = Math.round((user + system) / 1000);
      if (ms > 12_000) slow.push(`${part} ${ms}`);
    }
  for (const [name, list] of Object.entries(parts))
    for (const part of list) {
      const c = CASES[name];
      const long = part.repeat(Math.max(1, 1_000_000 / part.length));
      // Not the time on the clock: other programs may keep the machine busy.
      const started = process.cpuUsage();
      verdictsOf({
        files: {
          ...c.project,
          [c.file]: c.code,
          // Rust splits only the files that are not in a test folder.
          ...(name === 'Rust'
            ? { [c.test[0]]: c.test[1], 'src/web.rs': long }
            : { [c.test[0]]: `${c.test[1]}\n${long}` }),
          ...(name === 'Ruby' && { 'evals/a.rb': long }),
        },
        file: c.file,
        ci: ciText([c.run]),
      });
      const { user, system } = process.cpuUsage(started);
      const ms = Math.round((user + system) / 1000);
      if (ms > 16_000) slow.push(`${name} ${JSON.stringify(part)} ${ms}`);
    }
  expect(slow).toEqual([]);
}, 300_000);
