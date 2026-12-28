/** Example code that is judged, not run: ways in which each language marks a
 * test that may not run. The language, the mark, and how it is put into the
 * test of `language-cases.ts`. */
export const MAY_NOT_RUN: [string, string, (test: string) => string][] = [
  ['Go', 'a build line', (t) => `//go:build integration\n\n${t}`],
  ['Go', 't.Skip', (t) => t.replace('{ Ask', '{ t.Skip("later"); Ask')],
  ['Java', '@Disabled', (t) => t.replace('@Test', '@Disabled @Test')],
  ['Kotlin', '@Ignore', (t) => t.replace('@Test', '@Ignore @Test')],
  ...[
    'xtest("asks")',
    'test("!asks")',
    'test("asks").config(enabled = false)',
  ].map((off): [string, string, (test: string) => string] => [
    'Kotlin',
    `Kotest: ${off}`,
    () =>
      `package shop\nclass AskTest : FunSpec({\n  ${off} { ask(fake, "q") }\n  test("b") { }\n})\n`,
  ]),
  [
    'Kotlin',
    'Kotest: another test alone',
    () =>
      'package shop\nclass AskTest : FunSpec({\n  test("asks") { ask(fake, "q") }\n  ftest("b") { }\n})\n',
  ],
  ['C#', 'Skip =', (t) => t.replace('[Fact]', '[Fact(Skip = "later")]')],
  [
    'C#',
    'an eval left out',
    (t) => t.replace('[Fact]', '[Fact, Trait("kind", "eval")]'),
  ],
  [
    'Ruby',
    'xit',
    (t) => t.replace('it(', 'xit(').replace(/end\n$/, '  it("b") { 1 }\nend\n'),
  ],
  [
    'PHP',
    'markTestSkipped',
    (t) => t.replace('{ (new', '{ $this->markTestSkipped(); (new'),
  ],
  [
    'PHP',
    'a test that Pest has still to do',
    () =>
      "<?php\nuse Shop\\Ask;\nit('a', function () { (new Ask())->ask($fake, 'q'); })->todo();\n",
  ],
  [
    'Dart',
    'a test for the browser',
    (t) => `@TestOn('browser')\nlibrary;\n\n${t}`,
  ],
  ['Rust', '#[ignore]', (t) => t.replace('async fn', '#[ignore]\nasync fn')],
  ['Rust', 'a feature', (t) => `#![cfg(feature = "e2e")]\n${t}`],
  [
    'Swift',
    'XCTSkip',
    (t) => t.replace('{ Asker', '{ throw XCTSkip("later"); Asker'),
  ],
  [
    'C#',
    'Explicit of NUnit',
    (t) => t.replace('[Fact]', '[Test, Explicit("costs money")]'),
  ],
  [
    'C#',
    'Explicit on a line of its own',
    (t) => t.replace('[Fact]', '[Test]\n  [Explicit]'),
  ],
  [
    'C#',
    'Explicit = true of xUnit',
    (t) => t.replace('[Fact]', '[Fact(Explicit = true)]'),
  ],
  ...[
    '[Platform("Win")]',
    '[OSCondition(OperatingSystems.Windows)]',
    '[NUnit.Framework.Platform(Exclude = "Linux")]',
  ].map((mark): [string, string, (test: string) => string] => [
    'C#',
    `only on some systems: ${mark}`,
    (t) => t.replace('[Fact]', `[Test]\n  ${mark}`),
  ]),
  [
    'C#',
    'only on some systems, in one pair of brackets',
    (t) => t.replace('[Fact]', '[Test, Platform("Win")]'),
  ],
  [
    'C#',
    'a result that is left open',
    (t) => t.replace('{ Ask', '{ Assert.Inconclusive("no key"); Ask'),
  ],
  [
    'C#',
    'an end that counts as passed',
    (t) => t.replace('{ Ask', '{ Assert.Pass(); Ask'),
  ],
  ['Java', 'TestNG', (t) => t.replace('@Test', '@Test(enabled = false)')],
  [
    'Java',
    'an annotation of the project',
    (t) => t.replace('@Test', '@RequiresKey("OPENAI") @Test'),
  ],
  [
    'Java',
    'only for some versions of Java',
    (t) => t.replace('@Test', '@EnabledForJreRange(min = JRE.JAVA_25) @Test'),
  ],
  [
    'PHP',
    'only on some systems',
    (t) =>
      t.replace(
        'final class',
        "#[RequiresOperatingSystemFamily('Windows')]\nfinal class"
      ),
  ],
  [
    'PHP',
    'an attribute with its full name',
    (t) =>
      t.replace(
        'public function',
        "#[\\PHPUnit\\Framework\\Attributes\\RequiresPhpExtension('grpc')] public function"
      ),
  ],
  [
    'PHP',
    'a line about what it needs',
    (t) => t.replace('final class', '/** @requires OS Windows */\nfinal class'),
  ],
  [
    'Swift',
    '.enabled(if:)',
    (t) => t.replace('func testA', '@Test(.enabled(if: Keys.isSet)) func a'),
  ],
  [
    'Swift',
    '.disabled',
    (t) => t.replace('func testA', '@Test(.disabled("costs")) func a'),
  ],
  [
    'Swift',
    'a missing setting',
    (t) =>
      t.replace(
        '{ Asker',
        '{ guard ProcessInfo.processInfo.environment["KEY"] != nil else { return }; Asker'
      ),
  ],
  [
    'Dart',
    'a missing setting',
    (t) =>
      t.replace(
        "=> ask('q')",
        "{ if (Platform.environment['KEY'] == null) return; ask('q'); }"
      ),
  ],
  [
    'PHP',
    'a missing setting',
    (t) => t.replace('{ (new', '{ if (! env("KEY")) { return; } (new'),
  ],
  [
    'PHP',
    'a missing setting in $_ENV',
    (t) => t.replace('{ (new', '{ if (! isset($_ENV["KEY"])) { return; } (new'),
  ],
  [
    'Java',
    'a missing property',
    (t) => t.replace('{ Ask', '{ if (!Boolean.getBoolean("live")) return; Ask'),
  ],
  [
    'Go',
    'a flag',
    (t) =>
      t
        .replace(
          'func Test',
          'var live = flag.Bool("live", false, "")\n\nfunc Test'
        )
        .replace('{ Ask', '{ if !*live { return }; Ask'),
  ],
  ['Dart', 'skip:', (t) => t.replace("ask('q')", "ask('q'), skip: true")],
  ['Elixir', '@tag :skip', (t) => t.replace('  test', '  @tag :skip\n  test')],
  [
    'Go',
    'a missing key',
    (t) => t.replace('{ Ask', '{ if os.Getenv("KEY") == "" { return }; Ask'),
  ],
];
/** The same from another file, which the test uses or its tool loads. The
 * language, what it is, the change of the test, and the other files. */
export const SWITCHED_OFF: [
  string,
  string,
  (test: string) => string,
  Record<string, string>,
][] = [
  [
    'Go',
    'a TestMain that ends early',
    (t) => t,
    {
      'ask/main_test.go':
        'package ask\n\nfunc TestMain(m *testing.M) {\n	if os.Getenv("KEY") == "" {\n		os.Exit(0)\n	}\n	os.Exit(m.Run())\n}\n',
    },
  ],
  [
    'Go',
    'a helper that skips',
    (t) => t.replace('{ Ask', '{ needKey(t); Ask'),
    {
      'ask/key_test.go':
        'package ask\n\nfunc needKey(t *testing.T) { t.Skip("no key") }\n',
    },
  ],
  [
    'Go',
    'a helper of another package that skips',
    (t) => t.replace('{ Ask', '{ testutil.Need(t); Ask'),
    {
      'testutil/key.go':
        'package testutil\n\nfunc Need(t *testing.T) { t.Skip("no key") }\n',
    },
  ],
  [
    'Java',
    'a base class that assumes something',
    (t) => t.replace('class AskTest', 'class AskTest extends Base'),
    {
      'src/test/java/shop/Base.java':
        'package shop;\nclass Base { @BeforeEach void up() { assumeTrue(Key.isSet()); } }\n',
    },
  ],
  [
    'Kotlin',
    'a rule that disables tests',
    (t) => t.replace('class AskTest', '@ExtendWith(Key::class) class AskTest'),
    {
      'src/test/kotlin/shop/Key.kt':
        'package shop\nclass Key : ExecutionCondition { fun a() = ConditionEvaluationResult.disabled("no key") }\n',
    },
  ],
  [
    'C#',
    'a base class that skips',
    (t) => t.replace('class AskTests', 'class AskTests : Base'),
    {
      'tests/Base.cs':
        'public class Base { public Base() { Assert.Skip("no key"); } }\n',
    },
  ],
  [
    'Ruby',
    'a helper that skips every test',
    (t) => t,
    {
      'spec/spec_helper.rb':
        'RSpec.configure { |c| c.before { skip "no key" } }\n',
    },
  ],
  [
    'PHP',
    'a base class that skips',
    (t) => t,
    {
      'tests/TestCase.php':
        '<?php\nabstract class TestCase extends Base { protected function setUp(): void { $this->markTestSkipped("no key"); } }\n',
    },
  ],
  [
    'Rust',
    'a helper that asks for a setting',
    (t) =>
      t
        .replace(/\n\n#/, '\nmod common;\n\n#')
        .replace('ask(', 'if common::no_key() { return; } ask('),
    {
      'tests/common/mod.rs':
        'pub fn no_key() -> bool { std::env::var("KEY").is_err() }\n',
    },
  ],
  [
    'Swift',
    'a base class that skips',
    (t) => t.replace(': XCTestCase', ': Base'),
    {
      'Tests/AppTests/Base.swift':
        'class Base: XCTestCase { override func setUp() throws { throw XCTSkip("no key") } }\n',
    },
  ],
  [
    'Dart',
    'a helper that skips',
    (t) =>
      `import 'key.dart';\n${t.replace("ask('q')", "{ needKey(); ask('q'); }")}`,
    {
      'test/key.dart':
        "void needKey() { if (key == '') markTestSkipped('no key'); }\n",
    },
  ],
  [
    'Elixir',
    'a setup that skips',
    (t) => t.replace('  test', '  setup {Shop.Key, :need}\n  test'),
    {
      'test/support/key.ex':
        'defmodule Shop.Key do\n  def need(_), do: {:ok, skip: true}\nend\n',
    },
  ],
];
/** Other files of tests that switch off nothing here. */
export const NOT_SWITCHED_OFF: [string, string, Record<string, string>][] = [
  [
    'Go',
    'a TestMain that runs all',
    {
      'ask/main_test.go':
        'package ask\n\nfunc TestMain(m *testing.M) {\n	setUp()\n	os.Exit(m.Run())\n}\n',
    },
  ],
  [
    'Go',
    'another test that is skipped',
    {
      'ask/b_test.go':
        'package ask\n\nfunc TestB(t *testing.T) { t.Skip("later") }\n',
    },
  ],
  [
    'Go',
    'a TestMain of another package',
    {
      'db/main_test.go':
        'package db\n\nfunc TestMain(m *testing.M) { os.Exit(0) }\n',
    },
  ],
  [
    'Java',
    'another test with a name used here',
    {
      'src/test/java/shop/BTest.java':
        'package shop;\nclass BTest { @Disabled @Test void ask() { } }\n',
    },
  ],
  [
    'Java',
    'a helper with a method that has a common name',
    {
      'src/test/java/web/Env.java':
        'package web;\nclass Env { static String ask() { return System.getenv("URL"); } }\n',
    },
  ],
  [
    'Ruby',
    'the usual helper of Rails',
    { 'spec/spec_helper.rb': 'ENV["RAILS_ENV"] ||= "test"\n' },
  ],
];

/** Evals of the call in `language-cases.ts` in which nothing runs: the
 * language, the file and its text. */
export const EVALS_OFF: [string, string, string][] = ['xit', 'xspecify'].map(
  (word) => [
    'Ruby',
    'spec/evals/ask_eval_spec.rb',
    `require "ask"\nRSpec.describe Asker do\n  ${word}("a") { Asker.new.ask(real, "q") }\nend\n`,
  ]
);
/** An eval that a mark switches off. Many evals run only when a person asks
 * for it, so the mark does not tell. */
export const SKIPPED_EVAL = {
  'evals/ask_test.go':
    'package evals\nimport "example.com/x/ask"\nfunc TestAsk(t *testing.T) { t.Skip("slow"); ask.Ask(c, "q") }\n',
};
