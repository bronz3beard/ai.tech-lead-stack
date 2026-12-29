/** Example code that is judged, not run: tests that surely come to the AI call
 * of `language-cases.ts`, and tests that may not. */
import { CASES } from './language-cases';

const indented = (text: string, by: string) =>
  text.replace(/^(?=.)/gm, () => by);
/** A test with this body, and more code of the file. */
const go = (body: string, more = '') =>
  `package ask\n\nfunc TestAsk(t *testing.T) {\n${indented(body, '\t')}\n}\n\n${more}`;
const java = (body: string, more = '') =>
  `package shop;\nclass AskTest {\n${indented(more, '  ')}\n  @Test\n  void asks() throws Exception {\n${indented(body, '    ')}\n  }\n}\n`;
const kotlin = (body: string, more = '') =>
  `package shop\nclass AskTest {\n${indented(more, '  ')}\n  @Test\n  fun asks() {\n${indented(body, '    ')}\n  }\n}\n`;
const csharp = (body: string, more = '') =>
  `using Shop;\npublic class AskTests\n{\n${indented(more, '    ')}\n    [Fact]\n    public async Task Asks()\n    {\n${indented(body, '        ')}\n    }\n}\n`;
const ruby = (body: string, more = '') =>
  `RSpec.describe Asker do\n${indented(more, '  ')}\n  it "answers" do\n${indented(body, '    ')}\n  end\nend\n`;
const php = (body: string, more = '') =>
  `<?php\nuse Shop\\Ask;\nfinal class AskTest extends TestCase\n{\n${indented(more, '    ')}\n    public function testAsk(): void\n    {\n${indented(body, '        ')}\n    }\n}\n`;
const rust = (body: string, more = '') =>
  `use my_crate::ask::ask;\n\n#[tokio::test]\nasync fn asks() {\n${indented(body, '    ')}\n}\n\n${more}`;
const swift = (body: string, more = '') =>
  `@testable import App\nfinal class AskTests: XCTestCase {\n${indented(more, '    ')}\n    func testAsk() async throws {\n${indented(body, '        ')}\n    }\n}\n`;
const dart = (body: string, more = '') =>
  `import 'package:shop/ask.dart';\n\nvoid main() {\n${indented(more, '  ')}\n  test('asks', () async {\n${indented(body, '    ')}\n  });\n}\n`;
const elixir = (body: string, more = '') =>
  `defmodule Shop.AskTest do\n  use ExUnit.Case\n\n  test "asks" do\n${indented(body, '    ')}\n  end\n\n${indented(more, '  ')}\nend\n`;

/** The AI files, with what else the tests below use of them. */
const MORE: Readonly<Record<string, string>> = {
  Go: '\ntype Client struct{ c openai.Client }\n\nfunc New(c openai.Client) *Client { return &Client{c} }\nfunc (x *Client) Ask(q string) (Answer, error) { return Ask(x.c, q) }\n\ntype Server struct{ Asker *Client }\n\nfunc (s *Server) Handle(r *http.Request) { s.Asker.Ask(r.URL.Path) }\n',
  Java: '\nclass Asker {\n  private final OpenAIClient c;\n  Asker(OpenAIClient c) { this.c = c; }\n  String run(String q) throws Exception { return Ask.ask(c, q); }\n}\n',
  Kotlin:
    '\nclass Asker(val c: OpenAIClient) {\n  fun ask(q: String) = ask(c, q)\n}\n',
  'C#': '\npublic class Asker\n{\n    private readonly ChatClient _c;\n    public Asker(ChatClient c) { _c = c; }\n    public bool IsReady() => _c is not null;\n    public Task<string> Run(string q) => Ask.Go(_c, q);\n}\n',
};
export const codeOf = (name: string) => CASES[name].code + (MORE[name] ?? '');

/** The language, what the test does, and its file. */
type Row = [string, string, string];
const HELPER = 'func run(t *testing.T) {\n\tt.Helper()\n\tAsk(c, "q")\n}\n';

export const CLEAR: Row[] = [
  [
    'Go',
    'plain',
    go('got, _ := Ask(c, "q")\nif got != want {\n\tt.Error(got)\n}'),
  ],
  [
    'Go',
    'a table of cases',
    go(
      'for _, tt := range []struct {\n\tq string\n}{\n\t{"a"},\n\t{"b"},\n} {\n\tt.Run(tt.q, func(t *testing.T) {\n\t\tgot, err := Ask(c, tt.q)\n\t\tif tt.wantErr {\n\t\t\treturn\n\t\t}\n\t\tif got.Status != "" {\n\t\t\tt.Fatal(err)\n\t\t}\n\t})\n}'
    ),
  ],
  // The answer is used last, and the next round starts above it.
  [
    'Go',
    'an answer that is used in a loop',
    go('for _, q := range cases {\n\tgot := Ask(c, q)\n\tuse(got)\n}'),
  ],
  [
    'Go',
    'a short name at the end of the call, in a loop',
    go('for _, tc := range cases {\n\tgot := Ask(c, tc.q)\n\tuse(got)\n}'),
  ],
  [
    'Java',
    'an answer that is used in a loop',
    java(
      'for (var q : cases) {\n  var got = Ask.ask(fake, q);\n  use(got);\n}'
    ),
  ],
  [
    'Ruby',
    'an answer that is used in a loop',
    ruby('cases.each do |q|\n  got = Asker.new.ask(fake, q)\n  use(got)\nend'),
  ],
  [
    'Go',
    'a check that only fails the test',
    go('c, err := load()\nif err != nil {\n\tt.Fatal(err)\n}\nAsk(c, "q")'),
  ],
  [
    'Go',
    'in the condition itself',
    go('if _, err := Ask(c, "q"); err != nil {\n\tt.Fatal(err)\n}'),
  ],
  [
    'Go',
    'a value that makes the call',
    go(
      'c := New(fake)\nif c == nil {\n\tt.Fatal("none")\n}\ngot, err := c.Ask("q")\nif err != nil {\n\tt.Fatal(got, err)\n}'
    ),
  ],
  [
    'Go',
    'a value given to other code',
    go('s := &Server{\n\tAsker: New(fake),\n}\ns.Handle(r)'),
  ],
  ['Go', 'a helper of the file', go('run(t)', HELPER)],
  [
    'Go',
    'another test that ends early',
    go(
      'Ask(c, "q")',
      'func TestB(t *testing.T) {\n\tif !live {\n\t\treturn\n\t}\n\tother()\n}\n'
    ),
  ],
  [
    'Go',
    'a function before it that ends early',
    go(
      's := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\tif r.Method != "POST" {\n\t\treturn\n\t}\n\tw.Write(nil)\n}))\nAsk(client(s.URL), "q")'
    ),
  ],
  [
    'Go',
    'braces in a raw string',
    'package ask\n\nfunc TestAsk(t *testing.T) {\n\tbody := `{\n"a": 1\n}`\n\tAsk(c, body)\n}\n',
  ],
  [
    'Go',
    'a suite',
    'package ask\n\nfunc TestSuite(t *testing.T) { suite.Run(t, new(S)) }\n\nfunc (s *S) SetupTest() {\n\ts.c = New(fake)\n}\n\nfunc (s *S) TestAsk() {\n\ts.c.Ask("q")\n}\n',
  ],
  [
    'Java',
    'in an assertion',
    java('assertEquals("ok", Ask.ask(fake(), "q"));'),
  ],
  [
    'Java',
    'a stub before it that returns',
    java(
      'when(client.create(any())).thenAnswer(i -> {\n  return reply();\n});\nAsk.ask(client, "q");'
    ),
  ],
  [
    'Java',
    'in a try',
    java(
      'try (var c = open()) {\n  Ask.ask(c, "q");\n} catch (Exception e) {\n  fail(e);\n}'
    ),
  ],
  [
    'Java',
    'a field',
    java('ask.run("q");', 'private final Asker ask = new Asker(fake);\n'),
  ],
  [
    'Java',
    'made before each test',
    java(
      'ask.run("q");',
      'private Asker ask;\n\n@BeforeEach\nvoid setUp() {\n  ask = new Asker(fake);\n}\n'
    ),
  ],
  [
    'Java',
    'marks and parameters on lines of their own',
    'package shop;\nclass AskTest {\n  @ParameterizedTest\n  @ValueSource(strings = {"a", "b"})\n  void asks(String a,\n            String b) {\n    Ask.ask(fake, a);\n  }\n}\n',
  ],
  [
    'Kotlin',
    'a name with "if" in it',
    'package shop\nclass AskTest {\n  @Test\n  fun `asks if the key is set, else fails`() = runTest {\n    val asker = Asker(fake)\n    val got = asker.ask("q")\n    assertEquals("a", got)\n  }\n}\n',
  ],
  [
    'Kotlin',
    'Kotest',
    'package shop\nclass AskTest : FunSpec({\n  val asker = Asker(fake)\n  context("a") {\n    test("asks") {\n      asker.ask("q") shouldBe "a"\n    }\n  }\n})\n',
  ],
  [
    'C#',
    'made in the constructor',
    csharp(
      'await _ask.Run("q");',
      'private readonly Asker _ask;\n\npublic AskTests()\n{\n    _ask = new Asker(fake);\n}\n'
    ),
  ],
  [
    'C#',
    'without a body',
    'using Shop;\npublic class AskTests\n{\n    [Theory]\n    [InlineData("a")]\n    public async Task Asks(string q) => await Ask.Go(fake, q);\n}\n',
  ],
  [
    'Ruby',
    'let',
    ruby(
      'expect(asker.ask(fake, "q")).to eq("ok")',
      'let(:asker) { Asker.new }\n'
    ),
  ],
  [
    'Ruby',
    'a subject on one line',
    'RSpec.describe Asker do\n  subject { described_class.new.ask(fake, "q") }\n\n  it { is_expected.to eq("ok") }\nend\n',
  ],
  [
    'Ruby',
    'a setup block',
    'class AskerTest < ActiveSupport::TestCase\n  setup do\n    @asker = Asker.new\n  end\n\n  test "asks" do\n    assert_equal "ok", @asker.ask(fake, "q")\n  end\nend\n',
  ],
  [
    'PHP',
    'made before each test',
    php(
      '$this->assertSame("ok", $this->ask->ask($fake, "q"));',
      'private Ask $ask;\n\nprotected function setUp(): void\n{\n    $this->ask = new Ask();\n}\n'
    ),
  ],
  [
    'PHP',
    'Pest',
    "<?php\nuse Shop\\Ask;\n\ntest('asks', function () {\n    $ask = new Ask();\n\n    expect($ask->ask($fake, 'q'))->toBe('ok');\n});\n",
  ],
  [
    'Rust',
    'a guard that only fails the test',
    rust(
      'let Some(k) = key() else { panic!("no key") };\nask(&real(k), "q").await.unwrap();'
    ),
  ],
  [
    'Rust',
    'a parameter with a value for each run',
    'use my_crate::ask::ask;\n\n#[rstest]\n#[case("q")]\n#[case("r")]\n#[tokio::test]\nasync fn asks(#[case] q: &str, #[case(3)] n: u8) {\n    ask(&fake, q).await.unwrap();\n}\n',
  ],
  [
    'Rust',
    'its result is matched',
    rust(
      'match ask(&fake, "q").await {\n    Ok(x) => assert_eq!(x, "a"),\n    Err(e) => panic!("{e}"),\n}'
    ),
  ],
  [
    'Swift',
    'a guard that throws',
    swift(
      'guard let key = Keys.first else {\n    throw Missing()\n}\n_ = try await Asker().ask(key)'
    ),
  ],
  [
    'Swift',
    'a suite of Swift Testing',
    '@testable import App\n@Suite struct AskTests {\n    let asker = Asker()\n\n    @Test("answers")\n    func answers() async throws {\n        #expect(try await asker.ask("q") == "a")\n    }\n}\n',
  ],
  [
    'Dart',
    'in a group, after a setup',
    "import 'package:shop/ask.dart';\n\nvoid main() {\n  setUp(() {\n    prepare();\n  });\n\n  group('a', () {\n    test('asks', () async {\n      expect(await ask('q'), 'ok');\n    });\n  });\n}\n",
  ],
  [
    'Elixir',
    'its result is matched',
    elixir(
      'case Shop.Ask.ask("q") do\n  {:ok, x} -> assert x\nend\n\n{:ok, y} = Shop.Ask.ask("q")\nassert y'
    ),
  ],
  [
    'Go',
    'given to a helper that runs it',
    go(
      'withKey(t, func(k string) {\n\tAsk(real(k), "q")\n})',
      'func withKey(t *testing.T, f func(string)) {\n\tk := key()\n\tif k == "" {\n\t\tt.Fatal("no key")\n\t}\n\tf(k)\n}\n'
    ),
  ],
  [
    'Go',
    'a result given to a helper with a condition',
    go(
      'check(t, Ask(c, "q"), "a")',
      'func check(t *testing.T, got, want string) {\n\tif got != want {\n\t\tt.Error(got)\n\t}\n}\n'
    ),
  ],
  [
    'Go',
    'a function kept in a value',
    go(
      'ask := New(fake).Ask\nif got, _ := ask("q"); got != want {\n\tt.Error(got)\n}'
    ),
  ],
  [
    'Ruby',
    'given to a helper that runs it',
    ruby(
      'with_key do |k|\n  Asker.new.ask(k, "q")\nend',
      'def with_key\n  yield key || "none"\nend\n'
    ),
  ],
  [
    'C#',
    'a function that must fail',
    csharp(
      'var act = () => Ask.Go(fake, "");\nawait Assert.ThrowsAsync<ArgumentException>(act);'
    ),
  ],
  [
    'Dart',
    'tests in a function that main calls',
    "import 'package:shop/ask.dart';\n\nvoid askTests() {\n  test('asks', () => ask('q'));\n}\n\nvoid main() {\n  group('all', askTests);\n}\n",
  ],
];

export const NOT_CLEAR: Row[] = [
  [
    'Go',
    'a loop that goes on before its value makes the call',
    go(
      'for _, q := range cases {\n\ta := New(q)\n\tif q == "" {\n\t\tcontinue\n\t}\n\ta.Ask(q)\n}'
    ),
  ],
  ['Go', 'a return', go('if !live {\n\treturn\n}\nAsk(c, "q")')],
  [
    'Go',
    'a return on the same line',
    'package ask\n\nfunc TestAsk(t *testing.T) { if !live { return }; Ask(c, "q") }\n',
  ],
  [
    'Go',
    'a return after a condition in two parts',
    go('if k := key(); k == "" {\n\treturn\n}\nAsk(c, "q")'),
  ],
  ['Go', 'in a condition', go('if live {\n\tAsk(c, "q")\n}')],
  [
    'Go',
    'in an else',
    go('if !live {\n\tt.Log("no key")\n} else {\n\tAsk(c, "q")\n}'),
  ],
  [
    'Go',
    'in a switch',
    go(
      'switch key() {\ncase "":\n\tt.Log("no key")\ndefault:\n\tAsk(c, "q")\n}'
    ),
  ],
  [
    'Go',
    'a return in a loop',
    go(
      'for _, k := range keys {\n\tif k == "" {\n\t\treturn\n\t}\n}\nAsk(c, "q")'
    ),
  ],
  [
    'Go',
    'a loop that goes on',
    go(
      'for _, tt := range tests {\n\tif tt.live {\n\t\tcontinue\n\t}\n\tAsk(c, tt.q)\n}'
    ),
  ],
  ['Go', 'after "&&"', go('ok := live && Ask(c, "q")')],
  [
    'Go',
    'a return after the value is made',
    go('c := New(fake)\nif !live {\n\treturn\n}\nc.Ask("q")'),
  ],
  [
    'Go',
    'a return after the value stands in another',
    go(
      's := &Server{\n\tAsker: New(fake),\n}\nif !live {\n\treturn\n}\ns.Handle(r)'
    ),
  ],
  [
    'Go',
    'a return in a helper',
    go(
      'run(t)',
      'func run(t *testing.T) {\n\tif !live {\n\t\treturn\n\t}\n\tAsk(c, "q")\n}\n'
    ),
  ],
  [
    'Go',
    'a return before a helper',
    go('if !live {\n\treturn\n}\nrun(t)', HELPER),
  ],
  ['Go', 'a helper that no test calls', go('t.Log("a")', HELPER)],
  [
    'Java',
    'a return without braces',
    java('if (key == null) return;\nAsk.ask(real, "q");'),
  ],
  [
    'Java',
    'a condition on two lines',
    java(
      'if (key == null\n    || key.isEmpty()) {\n  return;\n}\nAsk.ask(real, "q");'
    ),
  ],
  [
    'Java',
    'in a condition without braces',
    java('if (key != null)\n  Ask.ask(real, "q");'),
  ],
  [
    'Java',
    'in a condition on the same line',
    java('if (key != null) Ask.ask(real, "q");'),
  ],
  [
    'Java',
    'an Optional',
    java('Optional.ofNullable(key).map(k -> Ask.ask(real(k), "q"));'),
  ],
  [
    'Java',
    'in one of two values',
    java('var r = key != null\n    ? Ask.ask(real, "q")\n    : null;'),
  ],
  [
    'Java',
    'a return when loading fails',
    java(
      'try {\n  load();\n} catch (Exception e) {\n  return;\n}\nAsk.ask(c, "q");'
    ),
  ],
  [
    'Java',
    'a method that is no test',
    java('other();', 'void asks2() throws Exception { Ask.ask(c, "q"); }\n'),
  ],
  [
    'Kotlin',
    'a return after "?:"',
    kotlin('val key = keys.first ?: return\nask(real(key), "q")'),
  ],
  ['Kotlin', 'in a let', kotlin('keys.first?.let { ask(real(it), "q") }')],
  [
    'Kotlin',
    'in a when',
    kotlin(
      'when (key) {\n  null -> println("no key")\n  else -> ask(real(key), "q")\n}'
    ),
  ],
  [
    'Kotlin',
    'a return in Kotest',
    'package shop\nclass AskTest : FunSpec({\n  test("asks") {\n    if (key == null) return@test\n    ask(real(key), "q") shouldBe "a"\n  }\n})\n',
  ],
  [
    'C#',
    'a return after a condition with "is"',
    csharp(
      'if (config["K"] is null) return;\nawait Ask.Go(Real(config), "q");'
    ),
  ],
  [
    'C#',
    'a return after a question to the value',
    csharp(
      'var ask = new Asker(real);\nif (!ask.IsReady())\n{\n    return;\n}\nawait ask.Run("q");'
    ),
  ],
  [
    'Ruby',
    'next',
    ruby('next unless key\nexpect(Asker.new.ask(real, "q")).to eq("ok")'),
  ],
  ['Ruby', 'a condition behind it', ruby('Asker.new.ask(real, "q") if key')],
  [
    'Ruby',
    'a condition behind it, on one line',
    'RSpec.describe "a" do\n  it("answers") { Asker.new.ask(real, "q") unless key.nil? }\nend\n',
  ],
  [
    'Ruby',
    'a condition around the tests',
    'if key\n  RSpec.describe "a" do\n    it("answers") { Asker.new.ask(real, "q") }\n  end\nend\n',
  ],
  [
    'Ruby',
    'a condition of the group',
    'RSpec.describe "a", if: key do\n  it("answers") { Asker.new.ask(real, "q") }\nend\n',
  ],
  ['Ruby', 'only the group names it', ruby('other')],
  [
    'PHP',
    'a return in Pest',
    "<?php\nuse Shop\\Ask;\n\ntest('asks', function () {\n    if (! $key) {\n        return;\n    }\n\n    expect((new Ask())->ask($real, 'q'))->toBe('ok');\n});\n",
  ],
  [
    'Rust',
    'a return after "let … else"',
    rust('let Some(k) = key() else { return };\nask(&real(k), "q").await;'),
  ],
  [
    'Rust',
    'in an "if let"',
    rust('if let Ok(k) = key() {\n    ask(&real(k), "q").await;\n}'),
  ],
  [
    'Rust',
    'in one arm of a match',
    rust(
      'match key() {\n    Ok(k) => ask(&real(k), "q").await,\n    Err(_) => (),\n}'
    ),
  ],
  [
    'Swift',
    'a return after "guard"',
    swift(
      'guard let key = Keys.first else {\n    return\n}\n_ = try await Asker().ask(key)'
    ),
  ],
  [
    'Dart',
    'a condition around the tests',
    "import 'package:shop/ask.dart';\n\nvoid main() {\n  if (live) {\n    test('asks', () => ask('q'));\n  }\n  test('other', () => 1);\n}\n",
  ],
  [
    'Dart',
    'a return before the tests',
    "import 'package:shop/ask.dart';\n\nvoid main() {\n  if (key == null) return;\n  test('asks', () => ask('q'));\n}\n",
  ],
  ['Dart', 'a return', dart("if (key == null) return;\nawait ask('q');")],
  [
    'Elixir',
    'in a case',
    elixir(
      'case key() do\n  :error -> :ok\n  {:ok, _} -> assert Shop.Ask.ask("q")\nend'
    ),
  ],
  [
    'Elixir',
    'in a with',
    elixir('with {:ok, k} <- key() do\n  Shop.Ask.ask(k)\nend'),
  ],
  [
    'Elixir',
    'in a cond',
    elixir('cond do\n  key() -> Shop.Ask.ask("q")\n  true -> :ok\nend'),
  ],
  ['Elixir', 'after "if"', elixir('if key(), do: Shop.Ask.ask("q")')],
  [
    'Elixir',
    'a condition around the test',
    'defmodule Shop.AskTest do\n  use ExUnit.Case\n\n  if key() do\n    test "asks" do\n      Shop.Ask.ask("q")\n    end\n  end\nend\n',
  ],
  [
    'Go',
    'given to a helper that may end first',
    go(
      'withKey(t, func(k string) {\n\tAsk(real(k), "q")\n})',
      'func withKey(t *testing.T, f func(string)) {\n\tk := key()\n\tif k == "" {\n\t\treturn\n\t}\n\tf(k)\n}\n'
    ),
  ],
  [
    'Go',
    'given to a helper that runs it on a condition',
    go(
      'withKey(t, func(k string) {\n\tAsk(real(k), "q")\n})',
      'func withKey(t *testing.T, f func(string)) {\n\tif k := key(); k != "" {\n\t\tf(k)\n\t}\n}\n'
    ),
  ],
  [
    'Go',
    'a return before a function kept in a value',
    go('ask := New(real).Ask\nif !live {\n\treturn\n}\nask("q")'),
  ],
  [
    'Go',
    'a return before the value is given to a function named like a check',
    go('c := New(real)\nif !live {\n\treturn\n}\nCheckout(ctx, c)'),
  ],
  [
    'Go',
    'a return before the value is given to a check of the file',
    go(
      'c := New(real)\nif !live {\n\treturn\n}\nverifyAnswer(t, c)',
      'func verifyAnswer(t *testing.T, c *Client) { c.Ask("q") }\n'
    ),
  ],
  [
    'Go',
    'some cases of a table left out',
    go(
      'tests := []struct {\n\tname string\n\tc    *Client\n}{\n\t{"live", New(real)},\n}\nfor _, tt := range tests {\n\tif !live {\n\t\tcontinue\n\t}\n\ttt.c.Ask("q")\n}'
    ),
  ],
  [
    'Kotlin',
    'given to a helper as a whole',
    'package shop\nclass AskTest {\n  private fun withKey(block: (String) -> Unit) {\n    keys.first?.let(block)\n  }\n\n  @Test\n  fun asks() = withKey { key ->\n    ask(real(key), "q")\n  }\n}\n',
  ],
  [
    'Java',
    'given to a helper that may end first',
    java(
      'withKey(key -> Ask.ask(real(key), "q"));',
      'private static void withKey(Consumer<String> action) {\n  if (KEY == null) return;\n  action.accept(KEY);\n}\n'
    ),
  ],
  [
    'C#',
    'given to a helper that may end first',
    csharp(
      'await WithKey(async key => await Ask.Go(Real(key), "q"));',
      'private static async Task WithKey(Func<string, Task> run)\n{\n    if (Key is null) return;\n    await run(Key);\n}\n'
    ),
  ],
  [
    'C#',
    'a return before a function that must fail',
    csharp(
      'var act = () => Ask.Go(real, "");\nif (Key is null) return;\nawait Assert.ThrowsAsync<ArgumentException>(act);'
    ),
  ],
  [
    'Ruby',
    'given to a helper that may not run it',
    ruby(
      'with_key do |k|\n  Asker.new.ask(k, "q")\nend',
      'def with_key\n  yield key if key\nend\n'
    ),
  ],
  [
    'Ruby',
    'given in braces to a helper that may end first',
    ruby(
      'with_key { |k| Asker.new.ask(k, "q") }',
      'def with_key\n  return unless key\n\n  yield key\nend\n'
    ),
  ],
  [
    'Ruby',
    'a condition behind the test',
    'RSpec.describe Asker do\n  it "answers" do\n    Asker.new.ask(real, "q")\n  end if key\nend\n',
  ],
  [
    'Ruby',
    'a condition behind a test in braces',
    'RSpec.describe Asker do\n  it("answers") { Asker.new.ask(real, "q") } if key\nend\n',
  ],
  [
    'PHP',
    'given to a helper that may end first',
    php(
      '$this->withKey(function (string $key) {\n    (new Ask())->ask(real($key), "q");\n});',
      'private function withKey(callable $run): void\n{\n    if (! $this->key) {\n        return;\n    }\n    $run($this->key);\n}\n'
    ),
  ],
  [
    'Rust',
    'given to a helper that may end first',
    rust(
      'with_key(|key| {\n    ask(&real(key), "q");\n}).await;',
      'async fn with_key<F: Fn(String)>(run: F) {\n    let Ok(key) = var("K") else { return };\n    run(key);\n}\n'
    ),
  ],
  [
    'Swift',
    'given to a helper that may end first',
    swift(
      'withKey { key in\n    _ = try await Asker().ask(key)\n}',
      'private func withKey(_ run: (String) -> Void) {\n    guard let key = Keys.first else { return }\n    run(key)\n}\n'
    ),
  ],
  [
    'Dart',
    'given to a helper that may end first',
    "import 'package:shop/ask.dart';\n\nvoid withKey(void Function(String) run) {\n  if (key == null) return;\n  run(key);\n}\n\nvoid main() {\n  test('asks', () {\n    withKey((key) => ask(key));\n  });\n}\n",
  ],
  [
    'Dart',
    'tests in a function that main calls on a condition',
    "import 'package:shop/ask.dart';\n\nvoid askTests() {\n  test('asks', () => ask('q'));\n}\n\nvoid main() {\n  if (live) askTests();\n}\n",
  ],
  [
    'Elixir',
    'given to a helper that may not run it',
    elixir(
      'with_key(fn key ->\n  Shop.Ask.ask(key)\nend)',
      'defp with_key(fun) do\n  if key(), do: fun.(key())\nend\n'
    ),
  ],
  [
    'Elixir',
    'a helper with a head for no key',
    elixir(
      'run(key())',
      'defp run(nil), do: :ok\ndefp run(key), do: Shop.Ask.ask(key)\n'
    ),
  ],
];

/** The same with the helper in a file of its own: the language, what it does,
 * the test, and the other file. */
export const HELPED: [...Row, Record<string, string>][] = [
  [
    'Go',
    'runs what it is given',
    go('withKey(t, func(k string) {\n\tAsk(real(k), "q")\n})'),
    {
      'ask/key_test.go':
        'package ask\n\nfunc withKey(t *testing.T, f func(string)) {\n\tk := key()\n\tif k == "" {\n\t\tt.Fatal("no key")\n\t}\n\tf(k)\n}\n',
    },
  ],
  [
    'Go',
    'runs all tests of the package',
    go('Ask(c, "q")'),
    {
      'ask/main_test.go':
        'package ask\n\nfunc TestMain(m *testing.M) {\n\tif err := load(); err != nil {\n\t\tlog.Fatal(err)\n\t}\n\tcode := m.Run()\n\tif code == 0 && leaks() {\n\t\tcode = 1\n\t}\n\tos.Exit(code)\n}\n',
    },
  ],
];
export const NOT_HELPED: [...Row, Record<string, string>][] = [
  [
    'Go',
    'may end before it runs what it is given',
    go('withKey(t, func(k string) {\n\tAsk(real(k), "q")\n})'),
    {
      'ask/key_test.go':
        'package ask\n\nfunc withKey(t *testing.T, f func(string)) {\n\tk := key()\n\tif k == "" {\n\t\treturn\n\t}\n\tf(k)\n}\n',
    },
  ],
  [
    'Go',
    'makes the call, but may end first',
    go('run(t)'),
    {
      'ask/run_test.go':
        'package ask\n\nfunc run(t *testing.T) {\n\tif !live {\n\t\treturn\n\t}\n\tAsk(c, "q")\n}\n',
    },
  ],
  [
    'Go',
    'may end before the tests of the package',
    go('Ask(c, "q")'),
    {
      'ask/main_test.go':
        'package ask\n\nfunc TestMain(m *testing.M) {\n\tif !live {\n\t\treturn\n\t}\n\tos.Exit(m.Run())\n}\n',
    },
  ],
  [
    'Go',
    'is given the value after a return',
    go('c := New(real)\nif !live {\n\treturn\n}\nverifyAnswer(t, c)'),
    {
      'ask/verify_test.go':
        'package ask\n\nfunc verifyAnswer(t *testing.T, c *Client) { c.Ask("q") }\n',
    },
  ],
  [
    'Ruby',
    'may not run what it is given',
    ruby('with_key do |k|\n  Asker.new.ask(k, "q")\nend'),
    {
      'spec/support/keys.rb':
        'module Keys\n  def with_key\n    yield key if key\n  end\nend\n',
    },
  ],
  [
    'Kotlin',
    'may not run what it is given',
    kotlin('withKey { ask(real(it), "q") }'),
    {
      'src/test/kotlin/shop/Keys.kt':
        'package shop\n\nfun withKey(block: (String) -> Unit) {\n  val key = keys.first ?: return\n  block(key)\n}\n',
    },
  ],
];

/** A setting that the test reads but does not depend on. */
export const READS_A_SETTING: Row[] = [
  ['Go', 'os.Getenv', go('Ask(c, os.Getenv("QUESTION"))')],
  [
    'Go',
    'a flag of another test',
    go('Ask(c, "q")', 'var size = flag.Int("size", 1, "")\n'),
  ],
  ['Java', 'getProperty', java('Ask.ask(fake, System.getProperty("q", "a"));')],
  ['Kotlin', 'getenv', kotlin('ask(fake, System.getenv("Q") ?: "a")')],
  [
    'C#',
    'GetEnvironmentVariable',
    csharp('await Ask.Go(fake, Environment.GetEnvironmentVariable("Q"));'),
  ],
  ['Ruby', 'ENV', ruby('Asker.new.ask(fake, ENV.fetch("Q", "a"))')],
  ['PHP', 'getenv', php('(new Ask())->ask($fake, getenv("Q"));')],
  [
    'Rust',
    'env::var',
    rust(
      'let q = std::env::var("Q").unwrap_or_default();\nask(&fake, &q).await.unwrap();'
    ),
  ],
  [
    'Swift',
    'environment[…]',
    swift(
      'let q = ProcessInfo.processInfo.environment["Q"]\n_ = try await Asker().ask(q ?? "a")'
    ),
  ],
];
