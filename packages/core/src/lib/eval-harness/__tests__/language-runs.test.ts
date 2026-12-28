import { parseWorkflow } from '../detect-gates';
import { ciFor } from '../language-checks';
import { languageOf } from '../language-links';
import { runsTest } from '../language-runs';

type Files = Record<string, string>;
/** The command, a test file, the other files, and the folder of the step. */
type Row = [run: string, test: string, files?: Files, dir?: string];
/** Whether the command takes the test in the file. */
function takes([run, test, files = {}, dir = '.']: Row) {
  const text = `on: pull_request\njobs:\n  t:\n    steps:\n      - run: ${JSON.stringify(run)}\n        working-directory: ${dir}\n`;
  const language = languageOf(test)!;
  const { whole } = ciFor({
    language,
    workflows: [parseWorkflow({ file: 'ci.yml', text })],
    otherCi: [],
  });
  expect(whole).toHaveLength(1);
  const texts = Object.entries(files).map(([file, t]) => ({ file, text: t }));
  return runsTest(texts)({ run: whole[0], file: test, language });
}

const SUITE = (inside: string, more = '') =>
  `<phpunit ${more}><testsuites><testsuite name="a">${inside}</testsuite></testsuites><source><exclude><directory>src/x</directory></exclude></source></phpunit>`;
const SLN = (project: string) =>
  `Project("{FAE0}") = "A", "${project}", "{1}"\nEndProject\n`;

it.each<[string, ...Row]>([
  ['the test folder of the step', 'bundle exec rspec', 'spec/a/ask_spec.rb'],
  ['a step in a folder', 'go test ./...', 'svc/ask/ask_test.go', {}, 'svc'],
  ['a package', 'go test ./...', 'ask/ask_test.go', { 'go.mod': 'module x\n' }],
  [
    'a workspace of Rust',
    'cargo test',
    'crates/ask/tests/ask.rs',
    {
      'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'every package, asked for',
    'cargo test --workspace',
    'crates/ask/src/lib.rs',
    {
      'Cargo.toml':
        '[package]\nname = "a"\n[workspace]\nmembers = ["crates/ask"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'a module of Maven',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml': '<modules>\n  <module>core</module>\n</modules>',
      'core/pom.xml': '<project/>',
    },
  ],
  [
    'a project of Gradle',
    './gradlew check',
    'libs/ask/src/test/kotlin/AskTest.kt',
    {
      'settings.gradle.kts': 'include(":app", ":libs:ask")\n',
      'libs/ask/build.gradle.kts': 'plugins {}\n',
      'build.gradle.kts':
        'dependencies { implementation(libs.x) { exclude(group = "y") } }\n',
    },
  ],
  [
    'a project of a solution',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('tests\\Shop.Tests\\Shop.Tests.csproj'),
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  [
    'a suite of PHPUnit',
    'vendor/bin/phpunit',
    'tests/Unit/AskTest.php',
    { 'phpunit.xml.dist': SUITE('<directory>./tests/Unit/</directory>') },
  ],
  [
    'a test target of Swift',
    'swift test',
    'Tests/AppTests/AskTests.swift',
    {
      'Package.swift':
        'let p = Package(targets: [.testTarget(name: "AppTests")])',
    },
  ],
  [
    'plain settings',
    'mix test',
    'test/ask_test.exs',
    {
      'test/test_helper.exs': 'ExUnit.start()\n',
      'mix.exs': 'defmodule X do end',
    },
  ],
])('a run takes %s', (_, ...row) => {
  expect(takes(row)).toBe(true);
});

it.each<[string, ...Row]>([
  [
    'a test outside the folder of the step',
    'go test ./...',
    'ask/ask_test.go',
    {},
    'svc',
  ],
  [
    'a name the tool does not look for',
    'bundle exec rspec',
    'test/ask_test.rb',
  ],
  [
    'a class Maven does not take for a test',
    'mvn verify',
    'src/test/java/AskEval.java',
  ],
  ['a folder Go leaves out', 'go test ./...', 'ask/testdata/a_test.go'],
  ['a helper of Rust tests', 'cargo test', 'tests/common/mod.rs'],
  [
    'another Go module',
    'go test ./...',
    'svc/ask/ask_test.go',
    { 'go.mod': 'module x\n', 'svc/go.mod': 'module x/svc\n' },
  ],
  [
    'a Rust package next to the one of the step',
    'cargo test',
    'crates/ask/tests/ask.rs',
    {
      'Cargo.toml':
        '[package]\nname = "a"\n[workspace]\nmembers = ["crates/ask"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'a Rust package the workspace leaves out',
    'cargo test',
    'crates/ask/tests/ask.rs',
    {
      'Cargo.toml':
        '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/ask"]\n',
      'crates/ask/Cargo.toml': '[package]\nname = "ask"\n',
    },
  ],
  [
    'a Maven module in a comment',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml': '<modules><!-- <module>core</module> --></modules>',
      'core/pom.xml': '<project/>',
    },
  ],
  [
    'a Maven module of a profile',
    'mvn verify',
    'core/src/test/java/AskTest.java',
    {
      'pom.xml':
        '<profiles><modules><module>core</module></modules></profiles>',
      'core/pom.xml': '<project/>',
    },
  ],
  [
    'a Gradle project in a comment',
    './gradlew test',
    'core/src/test/java/AskTest.java',
    { 'settings.gradle': "// include ':core'\n", 'core/build.gradle': '' },
  ],
  [
    'a project the solution does not name',
    'dotnet test',
    'tests/Shop.Tests/AskTests.cs',
    {
      'Shop.sln': SLN('src\\Shop\\Shop.csproj'),
      'tests/Shop.Tests/Shop.Tests.csproj': '<Project/>',
    },
  ],
  ['any PHP test without settings', 'vendor/bin/phpunit', 'tests/AskTest.php'],
  [
    'a folder outside the suites of PHPUnit',
    'vendor/bin/phpunit',
    'tests/Ai/AskTest.php',
    { 'phpunit.xml': SUITE('<directory>tests/Unit</directory>') },
  ],
  [
    'what a suite of PHPUnit leaves out',
    'vendor/bin/phpunit',
    'tests/AskTest.php',
    {
      'phpunit.xml': SUITE(
        '<directory>tests</directory><exclude>tests/AskTest.php</exclude>'
      ),
    },
  ],
  [
    'a Swift folder without a target',
    'swift test',
    'Tests/AppTests/AskTests.swift',
    { 'Package.swift': 'let p = Package(targets: [.target(name: "App")])' },
  ],
  // Settings with which a plain run leaves tests out.
  [
    'tests under a tag of .rspec',
    'rspec',
    'spec/a_spec.rb',
    { '.rspec': '--tag ~ai\n' },
  ],
  [
    'tests under a filter of a helper',
    'rspec',
    'spec/a_spec.rb',
    {
      'spec/spec_helper.rb':
        'RSpec.configure { |c| c.filter_run_excluding ai: true }',
    },
  ],
  [
    'tests under a filter of ExUnit',
    'mix test',
    'test/a_test.exs',
    { 'test/test_helper.exs': 'ExUnit.start(exclude: [:ai])\n' },
  ],
  [
    'skipped Maven tests',
    'mvn verify',
    'src/test/java/ATest.java',
    { 'pom.xml': '<skipTests>true</skipTests>' },
  ],
  [
    'Gradle tests without a class',
    './gradlew test',
    'src/test/java/ATest.java',
    { 'build.gradle': "test {\n  exclude '**/ATest*'\n}\n" },
  ],
  [
    'tests under a tag of Dart',
    'dart test',
    'test/a_test.dart',
    { 'dart_test.yaml': 'exclude_tags: ai\n' },
  ],
  [
    'a switched off test of Rust',
    'cargo test',
    'src/a.rs',
    { 'Cargo.toml': '[lib]\ntest = false\n' },
  ],
])('a run does not surely take %s', (_, ...row) => {
  expect(takes(row)).toBe(false);
});

it('stays fast on hostile 1 MB settings', () => {
  const asks: [string, string, string, string][] = [
    ['mvn verify', 'core/src/test/java/ATest.java', 'pom.xml', 'core/pom.xml'],
    [
      './gradlew test',
      'a/src/test/java/A.java',
      'settings.gradle',
      'a/build.gradle',
    ],
    ['cargo test', 'a/tests/a.rs', 'Cargo.toml', 'a/Cargo.toml'],
    ['dotnet test', 'a/A.cs', 'A.sln', 'a/A.csproj'],
    ['vendor/bin/phpunit', 'tests/ATest.php', 'phpunit.xml', '.rspec'],
    ['mix test', 'test/a_test.exs', 'mix.exs', 'test/test_helper.exs'],
  ];
  const parts = [
    ' ',
    '\n',
    '"',
    '<!--',
    '<profiles>',
    '<testsuites>',
    '<directory>',
    '<directory> ',
    '#',
    ' //',
    'a/',
    '\\',
    'exclude ',
    '[package]\n',
  ];
  for (const [run, test, one, two] of asks)
    for (const part of parts) {
      const text = part.repeat(1_000_000 / part.length);
      const started = Date.now();
      takes([run, test, { [one]: text, [two]: text }]);
      expect(Date.now() - started).toBeLessThan(2_000);
    }
}, 120_000);
