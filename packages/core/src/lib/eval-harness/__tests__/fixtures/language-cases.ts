/** Per language: an AI call, a test and an eval that use it, the same test of
 * something else, the files that describe the project, and the command that
 * runs all tests. */
export interface LanguageCase {
  file: string;
  code: string;
  test: [string, string];
  otherTest: string;
  eval: [string, string];
  project: Record<string, string>;
  run: string;
}
export const CASES: Record<string, LanguageCase> = {
  Go: {
    file: 'ask/ask.go',
    code: 'package ask\n\nimport (\n	"encoding/json"\n	"github.com/openai/openai-go"\n)\n\nfunc Ask(c openai.Client, q string) (Answer, error) {\n	var answer Answer\n	res, err := c.Responses.New(ctx, openai.Params{Input: q})\n	if err != nil {\n		return answer, err\n	}\n	err = json.Unmarshal([]byte(res.OutputText()), &answer)\n	return answer, err\n}\n',
    test: [
      'ask/ask_test.go',
      'package ask\n\nimport "testing"\n\nfunc TestAsk(t *testing.T) { Ask(fake, "q") }\n',
    ],
    otherTest:
      'package ask\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) { Total(1) }\n',
    eval: [
      'evals/main.go',
      'package main\n\nimport "example.com/x/ask"\n\nfunc main() { check(ask.Ask(c, "q")) }\n',
    ],
    project: { 'go.mod': 'module example.com/x\n' },
    run: 'go test ./...',
  },
  Java: {
    file: 'src/main/java/shop/Ask.java',
    code: 'package shop;\nimport com.openai.client.OpenAIClient;\nclass Ask {\n  static String ask(OpenAIClient c, String q) throws Exception {\n    var res = c.responses().create(params(q));\n    JsonNode answer = new ObjectMapper().readTree(res.text());\n    return answer.path("status").asText();\n  }\n}\n',
    test: [
      'src/test/java/shop/AskTest.java',
      'package shop;\nclass AskTest { @Test void a() { Ask.ask(fake, "q"); } }\n',
    ],
    otherTest:
      'package shop;\nclass AskTest { @Test void a() { Total.of(1); } }\n',
    eval: [
      'src/test/java/evals/AnswersEval.java',
      'package evals;\nimport shop.Ask;\nclass AnswersEval { @Test void a() { assertEquals("a", Ask.ask(real, "q")); } }\n',
    ],
    project: {},
    run: './gradlew test',
  },
  Kotlin: {
    file: 'src/main/kotlin/shop/Ask.kt',
    code: 'package shop\nimport com.openai.client.OpenAIClient\n\nfun ask(c: OpenAIClient, q: String): String {\n  val res = c.responses().create(params(q))\n  val answer = JSONObject(res.text())\n  return answer.getString("status")\n}\n',
    test: [
      'src/test/kotlin/shop/AskTest.kt',
      'package shop\nclass AskTest { @Test fun a() { ask(fake, "q") } }\n',
    ],
    otherTest: 'package shop\nclass AskTest { @Test fun a() { total(1) } }\n',
    eval: [
      'src/test/kotlin/evals/AnswersEval.kt',
      'package evals\nimport shop.ask\nclass AnswersEval { @Test fun a() { assertEquals("a", ask(real, "q")) } }\n',
    ],
    project: {},
    run: 'mvn -B verify',
  },
  'C#': {
    file: 'src/Ask.cs',
    code: 'using OpenAI.Chat;\nnamespace Shop;\npublic class Ask\n{\n    public static async Task<string> Go(ChatClient c, string q)\n    {\n        var res = await c.CompleteChatAsync(q);\n        var answer = JsonSerializer.Deserialize<Answer>(res.Value.Content[0].Text);\n        return answer.Status;\n    }\n}\n',
    test: [
      'tests/AskTests.cs',
      'using Shop;\npublic class AskTests { [Fact] public void A() { Ask.Go(fake, "q"); } }\n',
    ],
    otherTest:
      'using Shop;\npublic class AskTests { [Fact] public void A() { Total.Of(1); } }\n',
    eval: [
      'tests/AnswersEval.cs',
      'using Shop;\npublic class AnswersEval { [Fact] public void A() { Assert.Equal("a", Ask.Go(real, "q")); } }\n',
    ],
    project: {
      'tests/Tests.csproj': '<Project/>',
      'Shop.sln': 'Project("{FAE0}") = "Tests", "tests\\Tests.csproj", "{1}"\n',
    },
    run: 'dotnet test --filter "kind!=eval"',
  },
  Ruby: {
    file: 'lib/ask.rb',
    code: 'require "openai"\n\nclass Asker\n  def ask(client, q)\n    res = client.responses.create(input: q)\n    answer = JSON.parse(res.output_text)\n    answer["status"]\n  end\nend\n',
    test: [
      'spec/ask_spec.rb',
      'require "ask"\nRSpec.describe Asker do\n  it("a") { Asker.new.ask(fake, "q") }\nend\n',
    ],
    otherTest: 'RSpec.describe Total do\n  it("a") { Total.of(1) }\nend\n',
    eval: [
      'evals/answers_eval.rb',
      'require_relative "../lib/ask"\nexit 1 unless Asker.new.ask(real, "q") == "a"\n',
    ],
    project: {},
    run: 'bundle exec rspec',
  },
  PHP: {
    file: 'src/Ask.php',
    code: "<?php\nnamespace Shop;\nuse OpenAI\\Client;\nfinal class Ask\n{\n    public function ask(Client $c, string $q): string\n    {\n        $res = $c->responses()->create(['input' => $q]);\n        $answer = json_decode($res->outputText, true);\n        return $answer['status'];\n    }\n}\n",
    test: [
      'tests/AskTest.php',
      '<?php\nuse Shop\\Ask;\nfinal class AskTest extends TestCase { public function testA() { (new Ask())->ask($fake, "q"); } }\n',
    ],
    otherTest:
      '<?php\nuse Shop\\Total;\nfinal class AskTest extends TestCase { public function testA() { (new Total())->of(1); } }\n',
    eval: [
      'evals/answers.php',
      '<?php\nuse Shop\\Ask;\nassert((new Ask())->ask($real, "q") === "a");\n',
    ],
    project: {
      'phpunit.xml':
        '<phpunit><testsuites><testsuite name="a"><directory>tests</directory></testsuite></testsuites></phpunit>\n',
    },
    run: 'vendor/bin/phpunit',
  },
  Rust: {
    file: 'src/ask.rs',
    code: 'use async_openai::Client;\n\npub async fn ask(c: &Client, q: &str) -> Result<String, Error> {\n    let res = c.responses().create(req(q)).await?;\n    let answer: Value = serde_json::from_str(&res.output_text())?;\n    Ok(answer["status"].to_string())\n}\n',
    test: [
      'tests/ask.rs',
      'use my_crate::ask::ask;\n\n#[tokio::test]\nasync fn a() { ask(&fake, "q").await.unwrap(); }\n',
    ],
    otherTest: 'use my_crate::total::total;\n\n#[test]\nfn a() { total(1); }\n',
    eval: [
      'examples/answers_eval.rs',
      'use my_crate::ask;\n\nfn main() { assert_eq!(ask::ask(&real, "q"), "a"); }\n',
    ],
    project: { 'Cargo.toml': '[package]\nname = "my_crate"\n' },
    run: 'cargo test --all-features',
  },
  Swift: {
    file: 'Sources/App/Ask.swift',
    code: 'import Foundation\n\nstruct Asker {\n    func ask(_ q: String) async throws -> String {\n        let url = URL(string: "https://api.openai.com/v1/responses")!\n        let (data, _) = try await URLSession.shared.data(for: request(url, q))\n        let reply = try JSONDecoder().decode(Reply.self, from: data)\n        let answer = try JSONSerialization.jsonObject(with: Data(reply.text.utf8))\n        return describe(answer)\n    }\n}\n',
    test: [
      'Tests/AppTests/AskTests.swift',
      '@testable import App\nfinal class AskTests: XCTestCase { func testA() { Asker().ask("q") } }\n',
    ],
    otherTest:
      '@testable import App\nfinal class TotalTests: XCTestCase { func testA() { Total().of(1) } }\n',
    eval: [
      'Sources/evals/main.swift',
      'import App\nlet r = try await Asker().ask("q")\nprecondition(r == "a")\n',
    ],
    project: {
      'Package.swift':
        'let package = Package(name: "App", targets: [.target(name: "App"), .testTarget(name: "AppTests")])\n',
    },
    run: 'swift test',
  },
  Dart: {
    file: 'lib/ask.dart',
    code: "import 'dart:convert';\n\nFuture<String> ask(String q) async {\n  final res = await http.post(Uri.parse('https://api.openai.com/v1/responses'), body: q);\n  final reply = jsonDecode(res.body);\n  final answer = jsonDecode(reply['output_text']);\n  return answer['status'];\n}\n",
    test: [
      'test/ask_test.dart',
      "import 'package:shop/ask.dart';\nvoid main() { test('a', () => ask('q')); }\n",
    ],
    otherTest:
      "import 'package:shop/total.dart';\nvoid main() { test('a', () => total(1)); }\n",
    eval: [
      'evals/answers.dart',
      "import '../lib/ask.dart';\nvoid main() => check(ask('q'));\n",
    ],
    project: { 'pubspec.yaml': 'name: shop\n' },
    run: 'dart test',
  },
  Elixir: {
    file: 'lib/shop/ask.ex',
    code: 'defmodule Shop.Ask do\n  def ask(q) do\n    res = Req.post!("https://api.openai.com/v1/responses", json: %{input: q})\n    reply = Jason.decode!(res.body)\n    answer = Jason.decode!(reply["output_text"])\n    answer["status"]\n  end\nend\n',
    test: [
      'test/shop/ask_test.exs',
      'defmodule Shop.AskTest do\n  use ExUnit.Case\n  test "a", do: Shop.Ask.ask("q")\nend\n',
    ],
    otherTest:
      'defmodule Shop.TotalTest do\n  use ExUnit.Case\n  test "a", do: Shop.Total.of(1)\nend\n',
    eval: ['evals/answers.exs', 'true = Shop.Ask.ask("q") =~ "a"\n'],
    project: {},
    run: 'mix test',
  },
};
