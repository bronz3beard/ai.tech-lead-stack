/** Ordinary code that once got a wrong tick or a wrong gap. */
import type { Files } from './fixtures/graph-of';
import { CASES } from './fixtures/language-cases';
import {
  EVALS_OFF,
  MAY_NOT_RUN,
  NOT_SWITCHED_OFF,
  SWITCHED_OFF,
} from './fixtures/skipped-tests';
import { ciText, verdictsOf } from './fixtures/verdicts-of';

const GO = CASES.Go;
const go = { ...GO.project, [GO.file]: GO.code };
const HANDLER =
  'package web\nimport "example.com/x/ask"\nfunc Handle() { ask.Ask(c, "q") }\n';
/** `ask.rs` and what stands under it. */
const rust = (tests: string): Files => ({
  ...CASES.Rust.project,
  'src/ask.rs': `use async_openai::Client;\n\npub async fn ask(c: Client) {\n    c.responses().create(r).await;\n}\npub fn add(a: u8) -> u8 { a }\n${tests}`,
});
const WEB =
  'use crate::ask::ask;\npub fn handle() { ask(c); }\npub fn twice() {}\n';
/** The test of a language, with other code in it. */
const changed = (name: string, change: (text: string) => string): Files => {
  const c = CASES[name];
  return {
    ...c.project,
    [c.file]: c.code,
    [c.test[0]]: change(c.test[1]),
  };
};
/** A C# test of the call with the mark `mark`. */
const ownMark = (mark: string, more = '') =>
  `using Shop;\npublic class AskTests\n{\n    [${mark}] public void A() { Ask.Go(fake, "q"); }\n    ${more}\n}\n`;
/** A test that reaches the code from outside, or through a container. */
const outside = (name: string, file: string, text: string): Files => ({
  ...CASES[name].project,
  [CASES[name].file]: CASES[name].code,
  [file]: text,
});

type Want = 'present' | 'absent' | 'unknown';
/** What it shows, the language, its files, and the verdict for `CL-GATE`; for
 * `CL-TEST`, `present` is the only one there is. */
const ROWS: [string, string, Files, Want][] = [
  [
    'a Go test through a handler',
    'Go',
    {
      ...go,
      'web/h.go': HANDLER,
      'web/h_test.go': 'package web\nfunc TestH(t *testing.T) { Handle() }\n',
    },
    'present',
  ],
  [
    'a Go test over HTTP',
    'Go',
    {
      ...go,
      'e2e/e_test.go':
        'package e2e\nfunc TestH(t *testing.T) { http.Get("http://localhost:8080/v") }\n',
    },
    'unknown',
  ],
  [
    'a Go test that starts a program',
    'Go',
    {
      ...go,
      'e2e/e_test.go':
        'package e2e\nfunc TestH(t *testing.T) { exec.Command("./bin/server").Run() }\n',
    },
    'unknown',
  ],
  [
    'a Go module of its own',
    'Go',
    { ...changed('Go', (t) => t), 'ask/go.mod': 'module example.com/x/ask\n' },
    'unknown',
  ],
  // A test folder proves nothing: the file must hold a test.
  [
    'a helper in a test folder',
    'Go',
    {
      ...go,
      'test/server/main.go':
        'package main\nimport "example.com/x/ask"\nfunc main() { ask.Ask(c, "q") }\n',
    },
    'unknown',
  ],
  // Rust keeps tests inside the code file.
  [
    'a Rust test of the call, in its file',
    'Rust',
    rust(
      '#[cfg(test)]\nmod tests {\n    use super::*;\n    #[tokio::test]\n    async fn a() { ask(fake).await; }\n}\n'
    ),
    'present',
  ],
  [
    'a Rust test of another function, in its file',
    'Rust',
    rust('#[test]\nfn adds() { assert_eq!(add(1), 1); }\n'),
    'unknown',
  ],
  ...(
    [
      ['of its module', 'crate::ask::ask(fake);', 'present'],
      ['of the module around it', 'super::ask(fake);', 'present'],
      ['of another module', 'crate::cache::ask("q");', 'unknown'],
      ['of a type of the same name', 'uuid::Ask::ask(1);', 'unknown'],
      [
        'that another module gave',
        'use crate::cache::ask; ask("q");',
        'unknown',
      ],
      [
        'that another module gave with others',
        'use crate::cache::{ask, Entry}; ask("q");',
        'unknown',
      ],
      ['of its own', 'fn ask(a: u8) {} ask(1);', 'unknown'],
    ] satisfies [string, string, Want][]
  ).map(([what, call, want]): [string, string, Files, Want] => [
    `a Rust test that calls a function ${what}`,
    'Rust',
    {
      ...rust(
        `#[cfg(test)]\nmod tests {\n    #[test]\n    fn a() { ${call} }\n}\n`
      ),
      'src/cache.rs': 'pub fn ask(q: &str) -> u8 { 1 }\n',
    },
    want,
  ]),
  [
    'a Rust test of another function, in a file that uses the call',
    'Rust',
    {
      ...rust(''),
      'src/web.rs': `${WEB}#[cfg(test)]\nmod tests {\n    #[test]\n    fn a() { super::twice(); }\n}\n`,
    },
    'unknown',
  ],
  [
    'a Rust test of the call, in another file',
    'Rust',
    {
      ...rust(''),
      'src/web.rs': `pub fn twice() {}\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn a() { crate::ask::ask(fake); }\n}\n`,
    },
    'present',
  ],
  [
    'a use of the call by the tests of a file that another test uses',
    'Rust',
    {
      ...rust(''),
      'src/web.rs': `pub fn twice() {}\n#[cfg(test)]\nmod tests {\n    fn a() { crate::ask::ask(fake); }\n}\n`,
      'tests/web.rs':
        'use my_crate::web::twice;\n#[test]\nfn b() { twice(); }\n',
    },
    'unknown',
  ],
  [
    'Rust code left out of a test build',
    'Rust',
    {
      ...rust(''),
      'src/web.rs': `#[cfg(not(test))]\npub fn go() { crate::ask::ask(real); }\n#[test]\nfn b() { let n = 1; }\n`,
    },
    // The one test there is reaches nothing.
    'absent',
  ],
  // Go reads no file whose name starts with one of these signs.
  ...['ask/_ask_test.go', 'ask/.ask_test.go'].map(
    (file): [string, string, Files, Want] => [
      `Go: ${file}`,
      'Go',
      { ...go, [file]: GO.test[1] },
      'unknown',
    ]
  ),
  // The files of a Go package share their names, tests or not.
  ...(
    [
      ['a flag', 'ask', 'if !*live { return }', 'unknown'],
      ['a flag of another package', 'web', 'live := fake', 'present'],
      ['a flag that it does not use', 'ask', 'live := fake', 'present'],
    ] as const
  ).map(([what, dir, first, want]): [string, string, Files, Want] => [
    `Go: ${what} in another test file`,
    'Go',
    {
      ...changed('Go', (t) => t.replace('{ Ask', `{ ${first}; Ask`)),
      [`${dir}/b_test.go`]: `package ${dir}\n\nvar ${what === 'a flag that it does not use' ? 'slow' : 'live'} = flag.Bool("live", false, "")\n\nfunc TestB(t *testing.T) { total(1) }\n`,
    },
    want,
  ]),
  [
    'a Dart test for the machine that the run is on',
    'Dart',
    changed('Dart', (t) => `@TestOn('vm')\nlibrary;\n\n${t}`),
    'present',
  ],
  // An abstract class runs only through one that is made from it.
  ...(
    [
      ['Java', 'class AskTest', 'abstract class AskTest'],
      ['C#', 'public class AskTests', 'public abstract class AskTests'],
      ['PHP', 'final class', 'abstract class'],
    ] as const
  ).map(([name, from, to]): [string, string, Files, Want] => [
    `${name}: an abstract test class`,
    name,
    changed(name, (t) => t.replace(from, to)),
    'unknown',
  ]),
  [
    'a test class next to an abstract one',
    'Java',
    changed('Java', (t) => `${t}abstract class Base { }\n`),
    'present',
  ],
  // The same name on another value is another function.
  ...(
    [
      ['a call', 'ask(fake);', 'present'],
      ['a call by its path', 'super::ask(fake);', 'present'],
      [
        'a method of something else',
        'let tx = queue();\n tx.ask(1);',
        'unknown',
      ],
    ] as const
  ).map(([what, call, want]): [string, string, Files, Want] => [
    `Rust: ${what}`,
    'Rust',
    rust(`#[cfg(test)]\nmod t {\n  #[test]\n  fn a() { ${call} }\n}\n`),
    want,
  ]),
  ...(
    [
      ['on a new one', 'Asker::new(fake).ask("q");', 'present'],
      [
        'on a variable',
        'let mut a = Asker { c: fake };\n a.ask("q");',
        'present',
      ],
      ['by its path', 'Asker::ask(&a, "q");', 'present'],
      ['on a channel', 'tx.ask(1);', 'unknown'],
      [
        'on a channel next to it',
        'let a = Asker::new(fake);\n tx.ask(1);',
        'unknown',
      ],
      ['on what a function gives', 'made().ask("q");', 'unknown'],
    ] as const
  ).map(([what, call, want]): [string, string, Files, Want] => [
    `Rust: a method called ${what}`,
    'Rust',
    {
      ...CASES.Rust.project,
      'src/ask.rs': `use async_openai::Client;\npub struct Asker<C> { c: C }\nimpl<C: Into<Client>> crate::Ask for Asker<C> {\n    async fn ask(&self, q: &str) {\n        self.c.responses().create(r).await;\n    }\n}\n#[cfg(test)]\nmod t {\n  #[test]\n  fn a() { ${call} }\n}\n`,
    },
    want,
  ]),
  [
    'Rust: a test with the name of the function',
    'Rust',
    rust(
      '#[cfg(test)]\nmod t {\n  #[test]\n  fn ask() { super::add(1); }\n}\n'
    ),
    'unknown',
  ],
  // The test is there, but nothing says that it runs.
  ...MAY_NOT_RUN.map(([name, what, change]): [string, string, Files, Want] => [
    `${name}: ${what}`,
    name,
    changed(name, change),
    'unknown',
  ]),
  ...(
    [
      ['ask_freebsd_test.go', 'unknown'],
      ['ask_ios_test.go', 'unknown'],
      ['ask_arm_test.go', 'unknown'],
      ['ask_linux_s390x_test.go', 'unknown'],
      // No system and no processor, or nothing in front of its name.
      ['ask_base64_test.go', 'present'],
      ['linux_test.go', 'present'],
    ] satisfies [string, Want][]
  ).map(([name, want]): [string, string, Files, Want] => [
    `Go: a file with the name ${name}`,
    'Go',
    { ...go, [`ask/${name}`]: GO.test[1] },
    want,
  ]),
  ...(
    [
      ['Java', '@Test', '@Test @DisplayName("a") @Timeout(5)'],
      ['Java', 'Ask.ask(', 'Platform.setUp(); Ask.ask('],
      ['C#', '[Fact]', '[Fact, Trait("kind", "fast")]'],
      ['C#', 'fake', 'fake, Platform.Web'],
      ['PHP', 'final class', '#[CoversClass(Ask::class)]\nfinal class'],
    ] as const
  ).map(([name, from, to]): [string, string, Files, Want] => [
    `${name}: words that switch nothing off: ${to}`,
    name,
    changed(name, (t) => t.replace(from, to)),
    'present',
  ]),
  [
    'Kotlin: a test of Kotest in words with capitals',
    'Kotlin',
    changed(
      'Kotlin',
      () =>
        'package shop\nclass AskTest : BehaviorSpec({\n  Given("a question") {\n    When("asked") {\n      Then("answers") { ask(fake, "q") }\n    }\n  }\n})\n'
    ),
    'present',
  ],
  ...(
    [
      ['[Xunit.Fact]', 'present'],
      ['[NUnit.Framework.TestCase("a")]', 'present'],
      ['[TestMethod]', 'present'],
      // Attributes of the project or of another package: they may ask for
      // something first, or be no test at all.
      ['[RetryFact]', 'unknown'],
      ['[RetryTheory(MaxRetries = 3)]', 'unknown'],
      ['[LiveFact]', 'unknown'],
      ['[Keys.Fact]', 'unknown'],
      ['[Keys.Test]', 'unknown'],
      ['[SmokeTest]', 'unknown'],
      ['[SkippableFact]', 'unknown'],
    ] satisfies [string, Want][]
  ).map(([mark, want]): [string, string, Files, Want] => [
    `C#: a test with the mark ${mark}`,
    'C#',
    changed('C#', (t) => t.replace('[Fact]', mark)),
    want,
  ]),
  ...(
    [
      [
        'its own mark, outside of a folder for tests',
        { 'Shop.Checks/AskShould.cs': ownMark('LiveFact') },
        'unknown',
      ],
      [
        'its own mark, next to a test of something else',
        {
          'tests/AskTests.cs': ownMark(
            'LiveFact',
            '[Fact] public void B() { Total.Of(1); }'
          ),
        },
        'unknown',
      ],
      [
        'its own mark, next to a test of the call',
        {
          'tests/AskTests.cs': ownMark(
            'LiveFact',
            '[Fact] public void B() { Ask.Go(fake, "r"); }'
          ),
        },
        'present',
      ],
      [
        'a mark of its own with the name of one of xUnit',
        {
          'tests/AskTests.cs': ownMark('Fact'),
          'tests/FactAttribute.cs':
            'namespace Shop;\npublic class FactAttribute : Attribute { }\n',
        },
        'unknown',
      ],
      [
        'a mark of its own in the class that uses it',
        {
          'tests/AskTests.cs': ownMark('Fact'),
          'tests/Live.cs':
            'namespace Shop;\nstatic class Live { public class FactAttribute : Xunit.FactAttribute { } }\n',
        },
        'present',
      ],
    ] satisfies [string, Files, Want][]
  ).map(([name, tests, want]): [string, string, Files, Want] => [
    `C#: ${name}`,
    'C#',
    {
      ...CASES['C#'].project,
      [CASES['C#'].file]: CASES['C#'].code,
      ...tests,
    },
    want,
  ]),
  // XCTest runs the functions of a class only.
  ...(
    [
      ['on its own', 'func testClient() { Asker().ask("q") }', 'unknown'],
      [
        'on its own, with a line above it',
        '@MainActor\nfunc testClient() { Asker().ask("q") }',
        'unknown',
      ],
      [
        'in an extension of a class',
        'extension OtherTests {\n  @MainActor func testA() { Asker().ask("q") }\n}',
        'present',
      ],
      [
        'of Swift Testing, on its own',
        '@Test func testA() { Asker().ask("q") }',
        'present',
      ],
    ] satisfies [string, string, Want][]
  ).map(([what, code, want]): [string, string, Files, Want] => [
    `Swift: a function with the name of a test, ${what}`,
    'Swift',
    changed(
      'Swift',
      () =>
        `@testable import App\nfinal class OtherTests: XCTestCase { func testB() {} }\n${code}\n`
    ),
    want,
  ]),
  ...SWITCHED_OFF.map(
    ([name, what, change, files]): [string, string, Files, Want] => [
      `${name}: ${what}`,
      name,
      { ...changed(name, change), ...files },
      'unknown',
    ]
  ),
  ...NOT_SWITCHED_OFF.map(
    ([name, what, files]): [string, string, Files, Want] => [
      `${name}: ${what}`,
      name,
      { ...changed(name, (t) => t), ...files },
      'present',
    ]
  ),
  // The test goes through a running program or a container.
  [
    'a Spring test of a web address',
    'Java',
    outside(
      'Java',
      'src/test/java/web/WebTest.java',
      'package web;\nclass WebTest { @Autowired MockMvc mvc; @Test void a() { mvc.perform(get("/v1")); } }\n'
    ),
    'unknown',
  ],
  [
    'a test that gets its object from Spring',
    'Java',
    outside(
      'Java',
      'src/test/java/web/WebTest.java',
      'package web;\n@SpringBootTest class WebTest { @Autowired Shop s; @Test void a() { s.open(); } }\n'
    ),
    'unknown',
  ],
  [
    'a C# test of the whole server',
    'C#',
    outside(
      'C#',
      'tests/WebTests.cs',
      'class WebTests { [Fact] void A() { new WebApplicationFactory<Program>().CreateClient(); } }\n'
    ),
    'unknown',
  ],
  [
    'a Rack test',
    'Ruby',
    outside(
      'Ruby',
      'spec/web_spec.rb',
      'RSpec.describe "web" do\n  it("a") { get "/v1" }\nend\n'
    ),
    'unknown',
  ],
  [
    'a Laravel test of a web address',
    'PHP',
    outside(
      'PHP',
      'tests/WebTest.php',
      "<?php\nclass WebTest extends TestCase { public function testA() { $this->get('/v1'); } }\n"
    ),
    'unknown',
  ],
  // The framework finds the code behind an address, a command or a job.
  ...(
    [
      [
        'Ruby',
        'test/controllers/summaries_test.rb',
        'class SummariesTest < ActionDispatch::IntegrationTest\n  test "a" do\n    post summaries_url\n  end\nend\n',
      ],
      [
        'Ruby',
        'test/controllers/web_test.rb',
        'class WebTest < ActionController::TestCase\n  test "a" do\n    run_it\n  end\nend\n',
      ],
      [
        'Ruby',
        'spec/web_spec.rb',
        'RSpec.describe "web", type: :request do\n  it("a") { run_it }\nend\n',
      ],
      [
        'Ruby',
        'spec/requests/web_spec.rb',
        'RSpec.describe "web" do\n  it("a") { post(summaries_path) }\nend\n',
      ],
      [
        'Ruby',
        'spec/controllers/web_spec.rb',
        'RSpec.describe WebController do\n  it("a") { get :index }\nend\n',
      ],
      ...[
        "post(route('summaries.store'))",
        "postJson('api/summaries')",
        "artisan('summaries:run')",
        "actingAs($user)->get('api/a')",
        "withHeaders(['a' => 'b'])\n    ->postJson(route('a.b'), ['q' => 'x'])",
        "be($user)->from(route('home'))->post(route('a.b'))",
        "withoutExceptionHandling()->post(route('a.b'))",
      ].map(
        (call) =>
          [
            'PHP',
            'tests/WebTest.php',
            `<?php\nclass WebTest extends TestCase { public function testA() { $this->${call}; } }\n`,
          ] as const
      ),
      [
        'PHP',
        'tests/WebTest.php',
        "<?php\ntest('a', function () {\n    $response = $this\n        ->withToken('t')\n        ->getJson(route('a.b', 1));\n});\n",
      ],
      // Rails and RSpec know by the folder what a test is for.
      ...[
        'spec/requests/posts_spec.rb',
        'spec/system/posts_spec.rb',
        'spec/features/posts_spec.rb',
        'engines/shop/spec/controllers/posts_spec.rb',
      ].map(
        (file) =>
          [
            'Ruby',
            file,
            'RSpec.describe "Posts" do\n  it("a") { get post }\nend\n',
          ] as const
      ),
      ...[
        'test/integration/posts_test.rb',
        'test/system/posts_test.rb',
        'test/controllers/posts_test.rb',
      ].map(
        (file) =>
          [
            'Ruby',
            file,
            'class PostsTest < AppTest\n  test("a") { open_page }\nend\n',
          ] as const
      ),
      [
        'PHP',
        'tests/WebTest.php',
        "<?php\nuse function Pest\\Laravel\\get;\nit('a', function () { get('api/a'); });\n",
      ],
      [
        'PHP',
        'tests/WebTest.php',
        "<?php\nit('a', function () { Livewire::test('summary-form')->call('save'); });\n",
      ],
    ] as const
  ).map(([name, file, text], i): [string, string, Files, Want] => [
    `${name}: a test through the framework, ${i + 1}`,
    name,
    outside(name, file, text),
    'unknown',
  ]),
  [
    'a Ruby test that takes something out of a hash',
    'Ruby',
    outside(
      'Ruby',
      'spec/total_spec.rb',
      'RSpec.describe Total do\n  it("a") { params.delete(:id) }\nend\n'
    ),
    'absent',
  ],
  [
    'a PHP test that gets something out of a list',
    'PHP',
    outside(
      'PHP',
      'tests/TotalTest.php',
      "<?php\nclass TotalTest extends TestCase { public function testA() { $list->filter()->get('a'); $this->list->get('b'); } }\n"
    ),
    'absent',
  ],
  [
    'a Rust test that starts the program',
    'Rust',
    outside(
      'Rust',
      'tests/cli.rs',
      '#[test]\nfn a() { Command::cargo_bin("x").unwrap(); }\n'
    ),
    'unknown',
  ],
  [
    'a Swift test of the app',
    'Swift',
    outside(
      'Swift',
      'Tests/AppTests/UiTests.swift',
      'final class UiTests: XCTestCase { func testA() { XCUIApplication().launch() } }\n'
    ),
    'unknown',
  ],
  [
    'a Dart test that starts the program',
    'Dart',
    outside(
      'Dart',
      'test/cli_test.dart',
      "void main() { test('a', () => Process.run('dart', ['run'])); }\n"
    ),
    'unknown',
  ],
  [
    'a Phoenix test of a web address',
    'Elixir',
    outside(
      'Elixir',
      'test/web_test.exs',
      'defmodule WebTest do\n  use ExUnit.Case\n  test "a", %{conn: conn} do\n    get(conn, ~p"/v1")\n  end\nend\n'
    ),
    'unknown',
  ],
  [
    'a Go test that starts the program through a helper',
    'Go',
    {
      ...go,
      'testutil/run.go':
        'package testutil\nfunc Run() { exec.Command("./bin/server").Run() }\n',
      'e2e/e_test.go':
        'package e2e\nfunc TestH(t *testing.T) { testutil.Run() }\n',
    },
    'unknown',
  ],
  [
    'the same, with a helper that only its code shows to be one',
    'Go',
    {
      ...go,
      'internal/run/run.go':
        'package run\nfunc Run(t *testing.T) { exec.Command("./bin/server").Run() }\n',
      'e2e/e_test.go': 'package e2e\nfunc TestH(t *testing.T) { run.Run(t) }\n',
    },
    'unknown',
  ],
  [
    'code of the product that starts a program',
    'Go',
    {
      ...go,
      'testimonials/pdf.go':
        'package testimonials\nfunc Print() { exec.Command("wkhtmltopdf").Run() }\n',
      'web/h_test.go': 'package web\nfunc TestH(t *testing.T) { x := 1 }\n',
    },
    'absent',
  ],
  // The address stands somewhere else.
  ...(
    [
      [
        'Go',
        'e2e/e_test.go',
        'package e2e\nfunc TestH(t *testing.T) { http.Post(config.Base, "a", nil) }\n',
      ],
      [
        'Java',
        'src/test/java/web/WebTest.java',
        'package web;\nclass WebTest { @Test void a() { new OkHttpClient().newCall(Config.BASE); } }\n',
      ],
      [
        'Ruby',
        'spec/web_spec.rb',
        'RSpec.describe "web" do\n  it("a") { Net::HTTP.post(BASE, "a") }\nend\n',
      ],
      [
        'PHP',
        'tests/WebTest.php',
        '<?php\nclass WebTest extends TestCase { public function testA() { curl_init(BASE); } }\n',
      ],
      [
        'Rust',
        'tests/web.rs',
        '#[test]\nfn a() { ureq::post(BASE).call(); }\n',
      ],
      [
        'Swift',
        'Tests/AppTests/WebTests.swift',
        'final class WebTests: XCTestCase { func testA() { URLSession.shared.dataTask(with: base) } }\n',
      ],
      [
        'Dart',
        'test/web_test.dart',
        "void main() { test('a', () => http.post(Uri.parse(base))); }\n",
      ],
      [
        'Elixir',
        'test/web_test.exs',
        'defmodule WebTest do\n  use ExUnit.Case\n  test "a", do: Req.post!(url: @base)\nend\n',
      ],
    ] as const
  ).map(([name, file, text]): [string, string, Files, Want] => [
    `${name}: a test with a web client`,
    name,
    outside(name, file, text),
    'unknown',
  ]),
];

it.each(ROWS)('%s', (_, name, files, want) => {
  const { file, run } = CASES[name];
  const got = verdictsOf({ files, file, ci: ciText([run]) });
  expect(got['CL-GATE']).toMatch(new RegExp(`^${want}`));
  if (want === 'present') expect(got['CL-TEST']).toMatch(/^present/);
  // A tick for a test needs the same proof, but not that a run takes it.
  else if (name !== 'Go' || !files['ask/go.mod'])
    expect(got).not.toHaveProperty('CL-TEST');
});

describe('tests in another language', () => {
  const py = {
    'e2e/test_api.py':
      'import requests\ndef test_a():\n    requests.post("http://localhost:8080/v1")\n',
  };
  const gate = (files: Files, ...runs: string[]) =>
    verdictsOf({
      files: { ...go, ...files },
      file: GO.file,
      ci: ciText(['go test ./...', ...runs]),
    })['CL-GATE'];
  it('may reach the code when they call a running program', () => {
    expect(gate(py, 'pytest')).toBe('unknown ci.yml e2e/test_api.py');
    const otherTests = [
      { file: 'e2e/a.test.ts', text: "fetch('http://localhost:8080/v1')" },
    ];
    expect(
      verdictsOf({
        files: go,
        file: GO.file,
        ci: ciText(['npx vitest run']),
        otherTests,
      })['CL-GATE']
    ).toBe('unknown ci.yml e2e/a.test.ts');
  });
  it('may reach it when the address stands somewhere else', () => {
    for (const call of ['requests.post(API)', 'httpx.post(API)']) {
      const text = `def test_a():\n    ${call}\n`;
      expect(gate({ 'e2e/test_api.py': text }, 'pytest')).toBe(
        'unknown ci.yml e2e/test_api.py'
      );
    }
    const inTypeScript = (text: string) =>
      verdictsOf({
        files: go,
        file: GO.file,
        ci: ciText(['npx vitest run']),
        otherTests: [{ file: 'e2e/a.test.ts', text }],
      })['CL-GATE'];
    for (const call of ['fetch(`${API}/v1`)', 'axios.post(API)'])
      expect(inTypeScript(call)).toBe('unknown ci.yml e2e/a.test.ts');
    expect(inTypeScript('expect(add(1, 1)).toBe(2)')).toBe('absent');
  });
  it('reach nothing when no pull request runs them, or they call none', () => {
    expect(gate(py)).toBe('absent');
    expect(gate({ 'e2e/test_api.py': 'def test_a(): pass\n' }, 'pytest')).toBe(
      'absent'
    );
  });
});

describe('a workflow that not every pull request starts', () => {
  const files = changed('Go', (t) => t);
  const gate = (trigger: string) =>
    verdictsOf({
      files,
      file: GO.file,
      ci: ciText([GO.run], `{ pull_request: ${trigger} }`),
    })['CL-GATE'];
  it('is a tick only where every change starts it', () => {
    expect(gate('{ branches: [main] }')).toMatch(/^present/);
    expect(gate("{ paths: ['**.go'] }")).toMatch(/^present/);
    expect(gate('{ types: [labeled] }')).toMatch(/^unknown ci\.yml/);
    expect(gate("{ paths: ['docs/**'] }")).toBe(`absent ${GO.test[0]}`);
  });
});

describe('a variable that changes which tests a tool runs', () => {
  const gate = (name: string, setting: string) => {
    const { file, run } = CASES[name];
    const ci = `on: pull_request\n${setting}\njobs:\n  t:\n    steps:\n      - run: ${run}\n`;
    return verdictsOf({ files: changed(name, (t) => t), file, ci })['CL-GATE'];
  };
  it.each([
    ['Go', 'env:\n  GOFLAGS: -run=Fast'],
    ['Kotlin', 'env: { MAVEN_ARGS: -DskipTests }'],
    ['Kotlin', 'env: { MAVEN_OPTS: "-Xmx2g -DskipTests" }'],
    ['Ruby', 'env: { SPEC_OPTS: --tag fast }'],
    ['C#', 'env: { VSTestTestCaseFilter: kind=fast }'],
  ])('%s: no tick with %s', (name, setting) => {
    expect(gate(name, setting)).toMatch(/^unknown ci\.yml/);
  });
  it('is no tick when a step sets it', () => {
    const { file, run } = GO;
    for (const step of [
      'echo "GOFLAGS=-run=Fast" >> "$GITHUB_ENV"',
      'go env -w GOFLAGS=-run=Fast',
    ])
      expect(
        verdictsOf({
          files: changed('Go', (t) => t),
          file,
          ci: ciText([step, run]),
        })['CL-GATE']
      ).toMatch(/^unknown ci\.yml/);
  });
  it('is still a tick with other variables', () => {
    expect(gate('Go', 'env: { CGO_ENABLED: 0 }')).toMatch(/^present/);
    expect(gate('Kotlin', 'env: { MAVEN_OPTS: -Xmx2g }')).toMatch(/^present/);
  });
});

describe('the helpers that Rails and RSpec write', () => {
  const app = { 'app/services/asker.rb': CASES.Ruby.code };
  const gate = (files: Files, run: string) =>
    verdictsOf({
      files: { ...app, ...files },
      file: 'app/services/asker.rb',
      ci: ciText([run]),
    })['CL-GATE'];
  const TEST = 'test/services/asker_test.rb';
  const rails = (first: string) => ({
    [TEST]:
      'require "test_helper"\n\nclass AskerTest < ActiveSupport::TestCase\n  test "asks" do\n    Asker.new.ask(fake, "q")\n  end\nend\n',
    'test/test_helper.rb': `${first}\nrequire_relative "../config/environment"\nrequire "rails/test_help"\n\nmodule ActiveSupport\n  class TestCase\n    # Run tests in parallel with specified workers\n    parallelize(workers: :number_of_processors)\n\n    fixtures :all\n  end\nend\n`,
  });
  it('switch no test off by setting a variable', () => {
    for (const first of ['ENV["RAILS_ENV"] ||= "test"', "ENV['TZ'] = 'UTC'"])
      expect(gate(rails(first), 'bin/rails test')).toBe(
        `present ci.yml ${TEST}`
      );
    const spec = {
      'spec/services/asker_spec.rb':
        'require "rails_helper"\nRSpec.describe Asker do\n  it("asks") { Asker.new.ask(fake, "q") }\nend\n',
      'spec/rails_helper.rb':
        "require 'spec_helper'\nENV['RAILS_ENV'] ||= 'test'\nrequire_relative '../config/environment'\nabort('no') if Rails.env.production?\nrequire 'rspec/rails'\nbegin\n  ActiveRecord::Migration.maintain_test_schema!\nrescue ActiveRecord::PendingMigrationError => e\n  abort e.to_s.strip\nend\nRSpec.configure do |config|\n  config.use_transactional_fixtures = true\n  config.filter_rails_from_backtrace!\nend\n",
    };
    expect(gate(spec, 'bundle exec rspec')).toBe(
      'present ci.yml spec/services/asker_spec.rb'
    );
  });
  it('nor does a C# test that sets one', () => {
    const files = changed('C#', (t) =>
      t.replace(
        '{ Ask',
        '{ Environment.SetEnvironmentVariable("TZ", "UTC"); Ask'
      )
    );
    const { file, run, test } = CASES['C#'];
    expect(verdictsOf({ files, file, ci: ciText([run]) })['CL-GATE']).toBe(
      `present ci.yml ${test[0]}`
    );
  });
  it('nor by reading one, unless the helper may end there', () => {
    expect(gate(rails('puts ENV["CI"]'), 'bin/rails test')).toBe(
      `present ci.yml ${TEST}`
    );
    expect(gate(rails('exit if ENV["CI"] == "1"'), 'bin/rails test')).toBe(
      `unknown ci.yml ${TEST}`
    );
  });
});

describe('files that look like an eval', () => {
  const judge = (name: string, files: Files, file = CASES[name].file) =>
    verdictsOf({
      files: { ...CASES[name].project, [file]: CASES[name].code, ...files },
      file,
    })['CL-EVAL'];
  const ASK = 'import "example.com/x/ask"\n';
  const SERVER = `package main\n${ASK}func main() {\n\thttp.HandleFunc("/v1", func(w http.ResponseWriter, r *http.Request) { ask.Ask(c, "q") })\n\thttp.ListenAndServe(":80", nil)\n}\n`;
  const form = (name: string) =>
    `<?php\n\nnamespace App;\n\nuse Shop\\Ask;\n\nclass ${name} extends Component\n{\n    public function save()\n    {\n        $asker = new Ask();\n        $asker->ask($c, "q");\n    }\n}\n`;
  const job = (more: string) =>
    `class EvalsJob\n  def perform(id)\n    Asker.new.ask(c, id)\n  end\n${more}end\n`;
  it.each<[string, string, Files, string]>([
    [
      'code of the product that evaluates expressions',
      'Go',
      {
        'expr/eval.go': `package expr\n${ASK}func Eval() { ask.Ask(c, "q") }\n`,
      },
      'unknown expr/eval.go: nothing was found that runs it',
    ],
    [
      'the same, without the call',
      'Go',
      { 'expr/eval.go': 'package expr\nfunc Eval(n Node) int { return 1 }\n' },
      'absent expr/eval.go',
    ],
    [
      'an eval that the product uses',
      'Ruby',
      {
        'lib/eval.rb':
          'require_relative "ask"\nclass Checker\n  def go = Asker.new.ask(c, "q")\nend\nChecker.new.go\n',
        'lib/web.rb': 'require_relative "eval"\nChecker.new.go\n',
      },
      'unknown lib/eval.rb: it is perhaps no eval',
    ],
    [
      'a test of a product that evaluates something',
      'Go',
      {
        'grades/evaluate/evaluation.go': `package evaluate\n${ASK}func Grade() { ask.Ask(c, "q") }\n`,
        'grades/evaluate/evaluation_test.go':
          'package evaluate\nfunc TestGrade(t *testing.T) { Grade() }\n',
        'web/h.go':
          'package web\nimport "example.com/x/grades/evaluate"\nfunc H() { evaluate.Grade() }\n',
      },
      'unknown grades/evaluate/evaluation.go: it is perhaps no eval grades/evaluate/evaluation_test.go: it is perhaps no eval',
    ],
    [
      'a tool in a comment',
      'Go',
      { 'ask/doc.go': 'package ask\n// TODO: try promptfoo one day\n' },
      'absent',
    ],
    [
      'an eval over HTTP',
      'Go',
      {
        'evals/e.go':
          'package main\nfunc main() { http.Post("http://localhost:8080/v", "a", b) }\n',
      },
      'unknown evals/e.go',
    ],
    [
      'an eval that starts the program',
      'Go',
      {
        'evals/e.go':
          'package main\nfunc main() { exec.Command("./bin/server").Run() }\n',
      },
      'unknown evals/e.go',
    ],
    [
      'an eval in the tests of a Rust file',
      'Rust',
      {
        'src/evals.rs':
          'pub fn x() {}\n#[test]\nfn a() { assert!(crate::ask::ask(real)); }\n',
      },
      'present src/evals.rs',
    ],
    // Only `eval` and `evals` prove an eval: products have evaluations too.
    [
      'a server with evaluation in its name',
      'Go',
      { 'cmd/evaluation-api/main.go': SERVER },
      'unknown cmd/evaluation-api/main.go: it is perhaps no eval',
    ],
    [
      'a program with evaluation in its name',
      'Go',
      {
        'services/evaluation/main.go': `package main\n${ASK}func main() { run(ask.Ask) }\n`,
      },
      'unknown services/evaluation/main.go',
    ],
    [
      'a program with evaluate in its name',
      'Go',
      {
        'cmd/evaluate/main.go': `package main\n${ASK}func main() { ask.Ask(c, "q") }\n`,
      },
      'unknown cmd/evaluate/main.go: it is perhaps no eval',
    ],
    [
      'a server in a folder named eval',
      'Go',
      { 'services/eval/main.go': SERVER },
      'unknown services/eval/main.go: it is perhaps no eval',
    ],
    [
      'cases next to a server of the product',
      'Go',
      {
        'cmd/evaluation-api/main.go':
          'package main\nfunc main() { http.ListenAndServe(":80", nil) }\n',
        'evals/cases.json': '[]',
      },
      'unknown evals/cases.json',
    ],
    // A line in the first column that starts no statement ends no body.
    [
      'a form of the product',
      'PHP',
      { 'app/Livewire/EvaluationForm.php': form('EvaluationForm') },
      'unknown app/Livewire/EvaluationForm.php: it is perhaps no eval',
    ],
    [
      'a class with its brace on the next line',
      'PHP',
      { 'app/Evals/Form.php': form('Form') },
      'unknown app/Evals/Form.php: nothing was found that runs it',
    ],
    [
      'a readonly class',
      'PHP',
      { 'app/Evals/Form.php': form('Form').replace('class', 'readonly class') },
      'unknown app/Evals/Form.php: nothing was found that runs it',
    ],
    [
      'a class with a text block',
      'PHP',
      {
        'app/Evals/Form.php': form('Form').replace(
          '$asker',
          '$text = <<<EOT\nRate this.\nEOT;\n        $asker'
        ),
      },
      'unknown app/Evals/Form.php: nothing was found that runs it',
    ],
    [
      'settings that name the class',
      'PHP',
      {
        'config/eval.php':
          "<?php\nuse Shop\\Ask;\nreturn ['runner' => Ask::class, 'method' => 'ask'];\n",
      },
      'unknown config/eval.php',
    ],
    [
      'a script that gets its class from a container',
      'PHP',
      {
        'evals/run.php':
          '<?php\nuse Shop\\Ask;\n$ask = app(Ask::class)->ask($c, "q");\nassert($ask === "a");\n',
      },
      'present evals/run.php',
    ],
    [
      'a script that calls its own function without brackets',
      'Ruby',
      {
        'evals/run.rb':
          'require_relative "../lib/ask"\ndef run_all\n  exit 1 unless Asker.new.ask(real, "q") == "a"\nend\n\nrun_all\n',
      },
      'present evals/run.rb',
    ],
    [
      'a script that gives the call to a loop',
      'Elixir',
      { 'evals/run.exs': 'true = Enum.all?(["a"], &Shop.Ask.ask/1)\n' },
      'present evals/run.exs',
    ],
    [
      'a C# program without a class',
      'C#',
      {
        'evals/Program.cs':
          'using Shop;\n\nvar client = new ChatClient("m", key);\nforeach (var q in new[] { "a", "b" })\n{\n    Check(await Ask.Go(client, q));\n}\n',
      },
      'present evals/Program.cs',
    ],
    [
      'a C# class that nothing starts',
      'C#',
      {
        'evals/Runner.cs':
          'using Shop;\nnamespace Evals;\n\npublic class Runner\n{\n    public Task Run() => Ask.Go(client, "q");\n}\n',
      },
      'unknown evals/Runner.cs: nothing was found that runs it',
    ],
    [
      'a server of Echo',
      'Go',
      {
        'cmd/eval/main.go': `package main\n${ASK}func main() {\n\te := echo.New()\n\te.POST("/a", func(x echo.Context) error { ask.Ask(c, "q"); return nil })\n\te.Start(":80")\n}\n`,
      },
      'unknown cmd/eval/main.go: it is perhaps no eval',
    ],
    [
      'a test of a rule with a model that is not real',
      'Go',
      {
        'rules/eval_test.go': `package rules\n${ASK}func TestEval(t *testing.T) { ask.Ask(fakeClient, "1+1") }\n`,
      },
      'unknown rules/eval_test.go: it only shows or keeps its answers',
    ],
    [
      'a script with a function before its call',
      'PHP',
      {
        'evals/run.php':
          '<?php\nuse Shop\\Ask;\nfunction total($n)\n{\n    return $n;\n}\nassert((new Ask())->ask($c, "q") === "a");\n',
      },
      'present evals/run.php',
    ],
    [
      'a job with private in the first column',
      'Ruby',
      {
        'app/jobs/evals_job.rb': job(
          'private\n  def client\n    Asker\n  end\n'
        ),
      },
      'unknown app/jobs/evals_job.rb: nothing was found that runs it',
    ],
    [
      'a job with a text block',
      'Ruby',
      {
        'app/jobs/evals_job.rb': job(
          '  def text\n    <<~TEXT\nRate this.\nTEXT\n    Asker\n  end\n'
        ),
      },
      'unknown app/jobs/evals_job.rb: nothing was found that runs it',
    ],
  ])('%s', (_, name, files, want) => {
    expect(judge(name, files)).toBe(want);
  });
  it.each([
    ['one of xUnit', '[Fact]', '', 'present'],
    ['one it does not say what it is', '[LiveFact]', '', 'unknown'],
    [
      'its own, made from one of xUnit',
      '[Live.Fact]',
      'static class Live { public class FactAttribute : Xunit.FactAttribute { } }',
      'present',
    ],
    [
      'its own with brackets, made from one of xUnit',
      '[LiveTheory(3)]',
      'class LiveTheoryAttribute(int times) : TheoryAttribute { }',
      'present',
    ],
    [
      'its own, made from something else',
      '[LiveFact]',
      'class LiveFactAttribute : Attribute { }',
      'unknown',
    ],
  ])('a C# eval with a mark: %s', (_, mark, more, want) => {
    const file = 'tests/AnswersEval.cs';
    const text = `using Shop;\npublic class AnswersEval\n{\n    ${mark} public void A() { Assert.Equal("a", Ask.Go(real, "q")); }\n    ${more}\n}\n`;
    expect(judge('C#', { [file]: text })).toBe(
      want === 'present'
        ? `present ${file}`
        : `unknown ${file}: nothing was found that runs it`
    );
  });
  it('an eval in which nothing runs gives no tick, unless one more runs', () => {
    for (const [name, file, text] of EVALS_OFF) {
      expect([
        `unknown ${file}: a part of it is switched off`,
        `unknown ${file}: nothing was found that runs it`,
      ]).toContain(judge(name, { [file]: text }));
      const more = text.replace(
        /end\n$/,
        '  it("b") { expect(Asker.new.ask(c, "r")).to eq "a" }\nend\n'
      );
      expect(judge(name, { [file]: more })).toBe(`present ${file}`);
    }
  });
  it('the AI file is never its own eval', () => {
    const file = 'ask/eval.go';
    expect(judge('Go', {}, file)).toBe(`unknown ${file}`);
    const code = {
      'cmd/eval/main.go': `package main\n${GO.code}func main() { Ask(c, "q") }\n`,
    };
    expect(judge('Go', code, 'cmd/eval/main.go')).toBe(
      'unknown cmd/eval/main.go'
    );
  });
});
