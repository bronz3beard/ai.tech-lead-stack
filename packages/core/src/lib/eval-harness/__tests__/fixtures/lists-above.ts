/** Per language: a product whose function gets a question and what was said before,
 * and a test of it. `…` stands for the lines before the call, `†` for functions
 * beside it, and `‡` for the list that the test gives. */
interface Lists {
  file: string;
  code: string;
  test: [string, string];
  more?: Record<string, string>;
  /** A list with nothing in it, and one with a text. */
  empty: string;
  filled: string;
  /** By what they do, with the function beside it: they end with an empty list
   * before the call. */
  ends: Record<string, string | [string, string]>;
  /** They come to the call with it. */
  goesOn: Record<string, string | [string, string]>;
}
export const LISTS: Record<string, Lists> = {
  Go: {
    file: 'ask/ask.go',
    code: `package ask

import "github.com/openai/openai-go"

func Ask(c openai.Client, question string, history []string) (string, error) {
	messages := []openai.Message{}
…
	res, err := c.Responses.New(ctx, openai.Params{Input: append(messages, openai.UserMessage(question))})
	if err != nil {
		return "", err
	}
	return res.OutputText(), nil
}
†
`,
    test: [
      'ask/ask_test.go',
      `package ask

import "testing"

func TestAsk(t *testing.T) {
	if got, _ := Ask(fake, "Hello", ‡); got == "" {
		t.Fatal(got)
	}
}
`,
    ],
    more: { 'go.mod': 'module example.com/x\n' },
    empty: 'nil',
    filled: '[]string{"Hi"}',
    ends: {
      'a check': 'if len(history) == 0 { return "", ErrEmpty }',
      'a text made of it': `before, _ := json.Marshal(history)
if string(before) == "" { return "", ErrEmpty }`,
      'a count of a loop': `n := 0
for _, text := range history { n += len(text) }
if n == 0 { return "", ErrEmpty }`,
      'a loop around the call': `for _, text := range history {
  return c.Responses.Create(text), nil
}
if len(history) < 1 { return "", ErrEmpty }`,
      'an own check': [
        `if err := checked(history); err != nil { return "", err }`,
        `func checked(history []string) error {
  if len(history) == 0 { return ErrEmpty }
  return nil
}`,
      ],
      'an own check in two steps': [
        `err := first(history)
if err != nil { return "", err }`,
        `func first(all []string) error { return second(all) }
func second(all []string) error {
  if len(all) == 0 {
    return errors.New("none")
  }
  return nil
}`,
      ],
      'an own question': [
        `if !isStarted(history) { return "", ErrNew }`,
        `func isStarted(history []string) bool { return len(history) > 0 }`,
      ],
    },
    goesOn: {
      'a loop': `for _, text := range history {
  messages = append(messages, openai.UserMessage(text))
}`,
      'a value that a package makes of it': `before, err := json.Marshal(history)
if err != nil { return "", err }
messages = append(messages, openai.UserMessage(string(before)))`,
      'a budget': `if tokens(history) > maxTokens { return "", ErrLong }`,
      'a check of a package': `if err := v.Check(history); err != nil { return "", err }`,
      'an own function that fails for more': [
        `before, err := render(history)
if err != nil { return "", err }
messages = append(messages, before)`,
        `func render(history []string) (string, error) {
  if len(history) > 50 { return "", ErrLong }
  return strings.Join(history, ","), nil
}`,
      ],
      'an own check that calls itself': [
        `if err := checked(history); err != nil { return "", err }`,
        `func checked(history []string) error {
  if len(history) > 9 { return ErrLong }
  return checked(history)
}`,
      ],
    },
  },
  Java: {
    file: 'src/main/java/shop/Asker.java',
    code: `package shop;

import com.openai.client.OpenAIClient;

public class Asker {
    private final OpenAIClient client;

    public Asker(OpenAIClient client) {
        this.client = client;
    }

    public String ask(String question, List<String> history) {
        var params = new ArrayList<String>();
…
        params.add(question);
        return client.responses().create(paramsOf(params)).outputText();
    }
†
}
`,
    test: [
      'src/test/java/shop/AskerTest.java',
      `package shop;

class AskerTest {
    @Test
    void asks() {
        assertNotNull(new Asker(client).ask("Hello", ‡));
    }
}
`,
    ],
    empty: 'List.of()',
    filled: 'List.of("Hi")',
    ends: {
      'a check': 'if (history.isEmpty()) return "";',
      'a check of a library': 'Assert.notEmpty(history, "no history");',
      'the first of it':
        'if (history.stream().findFirst().isEmpty()) return "";',
      'an own check': [
        `checked(history);`,
        `private void checked(List<String> history) {
  if (history.isEmpty()) {
    throw new IllegalArgumentException("none");
  }
}`,
      ],
      'an own question': [
        `if (!isStarted(history)) return "";`,
        `private boolean isStarted(List<String> history) {
  return !history.isEmpty();
}`,
      ],
    },
    goesOn: {
      'a loop': 'for (String text : history) {\n  params.add(text);\n}',
      'a value that a library makes of it':
        'String before = mapper.writeValueAsString(history);\nparams.add(before);',
      'a budget': 'if (tokens.count(history) > MAX) throw new TooLong();',
      'a library that gets it': 'Collections.unmodifiableList(history);',
      'a check that it is there': 'Objects.requireNonNull(history);',
      'an own check of more': [
        `checked(history);`,
        `private void checked(List<String> history) {
  if (history.size() > 50) {
    throw new IllegalArgumentException("too long");
  }
}`,
      ],
      'an own question about more': [
        `if (!isShort(history)) return "";`,
        `private boolean isShort(List<String> history) {
  return tokens.count(history) < MAX;
}`,
      ],
    },
  },
  Kotlin: {
    file: 'src/main/kotlin/shop/Asker.kt',
    code: `package shop

import com.openai.client.OpenAIClient

class Asker(private val client: OpenAIClient) {
    fun ask(question: String, history: List<String>): String {
        val messages = mutableListOf<String>()
…
        messages.add(question)
        return client.responses().create(paramsOf(messages)).outputText()
    }
†
}
`,
    test: [
      'src/test/kotlin/shop/AskerTest.kt',
      `package shop

class AskerTest {
    @Test
    fun asks() {
        assertNotNull(Asker(client).ask("Hello", ‡))
    }
}
`,
    ],
    empty: 'emptyList()',
    filled: 'listOf("Hi")',
    ends: {
      'a check': 'if (history.isEmpty()) return ""',
      'the last of it': 'val last = history.lastOrNull() ?: return ""',
      'a rule': 'require(history.isNotEmpty())',
      'a check of the last of it':
        'if (history.lastOrNull()?.role != "user") return ""',
      'an own check on one line': [
        `checked(history)`,
        `private fun checked(history: List<String>) = require(history.isNotEmpty())`,
      ],
    },
    goesOn: {
      'a loop': 'for (text in history) {\n  messages.add(text)\n}',
      'a value of a library': 'messages.add(Json.encodeToString(history))',
      'a budget': 'require(tokens(history) <= MAX) { "too long" }',
      'an own function that ends early': [
        `remember(history)`,
        `private fun remember(history: List<String>) {
  if (history.isEmpty()) return
  store.save(history)
}`,
      ],
    },
  },
  'C#': {
    file: 'src/Asker.cs',
    code: `using OpenAI.Chat;

namespace Shop;

public class Asker(ChatClient client)
{
    public async Task<string> AskAsync(string question, IReadOnlyList<string> history)
    {
        var messages = new List<ChatMessage>();
…
        messages.Add(new UserChatMessage(question));
        ChatCompletion done = await client.CompleteChatAsync(messages);
        return done.Content[0].Text;
    }
†
}
`,
    test: [
      'tests/AskerTests.cs',
      `using Shop;

public class AskerTests
{
    [Fact]
    public async Task Asks()
    {
        Assert.NotNull(await new Asker(client).AskAsync("Hello", ‡));
    }
}
`,
    ],
    more: {
      'tests/Shop.Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk" />\n',
    },
    empty: '[]',
    filled: '["Hi"]',
    ends: {
      'a check': 'if (history.Count == 0) return "";',
      'the last of it': 'if (history.LastOrDefault() is null) return "";',
      'a check of a library': 'Guard.IsNotEmpty(history);',
      'an own check': [
        `Check(history);`,
        `private static void Check(IReadOnlyList<string> history)
{
  if (history.Count == 0)
  {
    throw new ArgumentException("none");
  }
}`,
      ],
    },
    goesOn: {
      'a loop':
        'foreach (var text in history)\n{\n  messages.Add(new UserChatMessage(text));\n}',
      'a function that gets it': 'AddHistory(messages, history);',
      'a budget': 'if (Tokens.Count(history) > Max) throw new TooLong();',
      'an own function that adds it': [
        `AddHistory(messages, history);`,
        `private static void AddHistory(List<ChatMessage> messages, IReadOnlyList<string> history)
{
  foreach (var text in history)
  {
    messages.Add(new UserChatMessage(text));
  }
}`,
      ],
    },
  },
  Ruby: {
    file: 'lib/asker.rb',
    code: `require "openai"

class Asker
  def ask(question, history)
    messages = []
…
    messages << { role: "user", content: question }
    OpenAI::Client.new.chat(parameters: { messages: messages })
  end
†
end
`,
    test: [
      'spec/asker_spec.rb',
      `require "asker"

RSpec.describe Asker do
  it "asks" do
    expect(Asker.new.ask("Hello", ‡)).to be_a(Hash)
  end
end
`,
    ],
    empty: '[]',
    filled: '["Hi"]',
    ends: {
      'a check': 'return "" if history.empty?',
      'the last of it': 'last = history.last\nreturn "" if last.nil?',
      'a choice': 'return "" unless history.any?',
      'an own check without brackets': [
        `check history`,
        `def check(history)
  raise ArgumentError, "none" if history.empty?
end`,
      ],
    },
    goesOn: {
      'a loop': 'for text in history\n  messages << text\nend',
      'a block': 'history.each do |text|\n  messages << text\nend',
      'a budget': 'raise TooLong if tokens(history) > MAX',
      'a function that gets it': 'remember(history)',
      'an own check of more': [
        `check history`,
        `def check(history)
  raise ArgumentError, "too long" if history.size > 50
end`,
      ],
    },
  },
  PHP: {
    file: 'src/Asker.php',
    code: `<?php

namespace App;

use OpenAI\\Contracts\\ClientContract;

class Asker
{
    public function __construct(private ClientContract $client) {}

    public function ask(string $question, array $history): string
    {
        $messages = [];
…
        $messages[] = ['role' => 'user', 'content' => $question];
        return $this->client->chat()->create(['messages' => $messages])->text;
    }
†
}
`,
    test: [
      'tests/AskerTest.php',
      `<?php

use App\\Asker;
use PHPUnit\\Framework\\TestCase;

class AskerTest extends TestCase
{
    public function testAsk(): void
    {
        $this->assertNotNull((new Asker($this->client))->ask('Hello', ‡));
    }
}
`,
    ],
    more: {
      'phpunit.xml':
        '<phpunit><testsuites><testsuite name="a"><directory>tests</directory></testsuite></testsuites></phpunit>\n',
      'composer.json': '{ "autoload": { "psr-4": { "App\\\\": "src/" } } }\n',
    },
    empty: '[]',
    filled: "['Hi']",
    ends: {
      'a check': "if (!$history) return '';",
      'the last of it': "$last = end($history);\nif (!$last) return '';",
      'a check of a library': 'Assert::notEmpty($history);',
      'an own check': [
        `$this->check($history);`,
        `private function check(array $history): void
{
  if (count($history) === 0) {
    throw new InvalidArgumentException("none");
  }
}`,
      ],
    },
    goesOn: {
      'a loop': 'foreach ($history as $text) {\n  $messages[] = $text;\n}',
      'a budget':
        'if ($this->tokens($history) > self::MAX) throw new TooLong();',
      'a function that gets it': '$this->remember($history);',
      'an own check of more': [
        `$this->check($history);`,
        `private function check(array $history): void
{
  if (count($history) > 50) {
    throw new InvalidArgumentException("too long");
  }
}`,
      ],
    },
  },
  Rust: {
    file: 'src/ask.rs',
    code: `use async_openai::Client;

pub async fn ask(client: &Client, question: &str, history: &[String]) -> Result<String, Error> {
    let mut messages: Vec<String> = Vec::new();
…
    messages.push(question.to_string());
    let res = client.responses().create(request(messages)).await?;
    Ok(res.output_text())
}
†
`,
    test: [
      'tests/ask.rs',
      `use shop::ask::ask;

#[tokio::test]
async fn asks() {
    assert!(ask(&client(), "Hello", ‡).await.is_ok());
}
`,
    ],
    more: {
      'Cargo.toml': '[package]\nname = "shop"\n',
      'src/lib.rs': 'pub mod ask;\n',
    },
    empty: '&[]',
    filled: '&["Hi".to_string()]',
    ends: {
      'a check': 'if history.is_empty() { return Err(Error::Empty); }',
      'the last of it': 'let last = history.last().ok_or(Error::Empty)?;',
      'a rule': 'ensure!(!history.is_empty(), "no history");',
      'an own check': [
        `check(history)?;`,
        `fn check(history: &[String]) -> Result<(), Error> {
    if history.is_empty() {
        return Err(Error::Empty);
    }
    Ok(())
}`,
      ],
    },
    goesOn: {
      'a loop': 'for text in history {\n  messages.push(text.clone());\n}',
      'a value of a library':
        'let before = serde_json::to_string(history)?;\nmessages.push(before);',
      'a budget': 'if tokens(history) > MAX { return Err(Error::TooLong); }',
      'an own check of more': [
        `check(history)?;`,
        `fn check(history: &[String]) -> Result<(), Error> {
    if history.len() > 50 {
        return Err(Error::TooLong);
    }
    Ok(())
}`,
      ],
    },
  },
  Swift: {
    file: 'Sources/App/Asker.swift',
    code: `import Foundation

struct Asker {
    func ask(_ question: String, history: [String]) async throws -> String {
        var messages: [String] = []
…
        messages.append(question)
        let url = URL(string: "https://api.openai.com/v1/responses")!
        let (data, _) = try await URLSession.shared.data(for: request(url, messages))
        return String(decoding: data, as: UTF8.self)
    }
†
}
`,
    test: [
      'Tests/AppTests/AskerTests.swift',
      `@testable import App
final class AskerTests: XCTestCase {
    func testAsk() async throws {
        let answer = try await Asker().ask("Hello", history: ‡)
        XCTAssertFalse(answer.isEmpty)
    }
}
`,
    ],
    more: {
      'Package.swift':
        'let package = Package(name: "App", targets: [.target(name: "App"), .testTarget(name: "AppTests")])\n',
    },
    empty: '[]',
    filled: '["Hi"]',
    ends: {
      'a check': 'guard !history.isEmpty else { return "" }',
      'the last of it': 'guard let last = history.last else { return "" }',
      'a rule': 'precondition(!history.isEmpty)',
      'an own check': [
        `try check(history: history)`,
        `func check(history: [String]) throws {
  guard !history.isEmpty else { throw AskError.empty }
}`,
      ],
    },
    goesOn: {
      'a loop': 'for text in history {\n  messages.append(text)\n}',
      'a value of a library':
        'let before = try JSONEncoder().encode(history)\nmessages.append(text(before))',
      'a value that may be missing':
        'guard let before = try? JSONEncoder().encode(history) else { return "" }',
      'an own check of more': [
        `try check(history: history)`,
        `func check(history: [String]) throws {
  guard history.count < 50 else { throw AskError.long }
}`,
      ],
    },
  },
  Dart: {
    file: 'lib/asker.dart',
    code: `import 'package:http/http.dart' as http;

class Asker {
  Future<String> ask(String question, List<String> history) async {
    final messages = <String>[];
…
    messages.add(question);
    final res = await http.post(Uri.parse('https://api.openai.com/v1/responses'), body: messages);
    return res.body;
  }
†
}
`,
    test: [
      'test/asker_test.dart',
      `import 'package:shop/asker.dart';
import 'package:test/test.dart';

void main() {
  test('asks', () async {
    expect(await Asker().ask('Hello', ‡), isNotEmpty);
  });
}
`,
    ],
    more: { 'pubspec.yaml': 'name: shop\n' },
    empty: '[]',
    filled: "['Hi']",
    ends: {
      'a check': "if (history.isEmpty) return '';",
      'the last of it': "if (history.lastOrNull == null) return '';",
      'an own check': [
        `_check(history);`,
        `void _check(List<String> history) {
  if (history.isEmpty) throw ArgumentError("none");
}`,
      ],
    },
    goesOn: {
      'a loop': 'for (final text in history) {\n  messages.add(text);\n}',
      'a budget': 'if (tokens(history) > max) throw TooLong();',
      'a value of a library': 'messages.add(jsonEncode(history));',
      'an own check of more': [
        `_check(history);`,
        `void _check(List<String> history) {
  if (history.length > 50) throw ArgumentError("too long");
}`,
      ],
    },
  },
  Elixir: {
    file: 'lib/shop/ask.ex',
    code: `defmodule Shop.Ask do
  def ask(question, history) do
…
    res = Req.post!("https://api.openai.com/v1/responses", json: %{input: question})
    res.body["output_text"]
  end
†
end
`,
    test: [
      'test/shop/ask_test.exs',
      `defmodule Shop.AskTest do
  use ExUnit.Case

  test "asks" do
    assert is_binary(Shop.Ask.ask("Hello", ‡))
  end
end
`,
    ],
    empty: '[]',
    filled: '["Hi"]',
    ends: {
      'a check': 'if history == [], do: raise(ArgumentError)',
      'the last of it':
        'if List.last(history) == nil, do: raise(ArgumentError)',
      'a list of the calls': `Enum.each(history, fn text ->
  Req.get!(text)
end)
if Enum.empty?(history), do: raise(ArgumentError)`,
      'an own check': [
        `check!(history)`,
        `def check!(history) do
  if history == [], do: raise(ArgumentError)
end`,
      ],
      'a clause of an own check': [
        `check!(history)`,
        `def check!([]), do: raise(ArgumentError)
def check!(_), do: :ok`,
      ],
    },
    goesOn: {
      'a loop': 'for text <- history do\n  IO.puts(text)\nend',
      'a budget': 'if tokens(history) > @max, do: raise(ArgumentError)',
      'a value of a library': 'before = Jason.encode!(history)',
      'an own check of more': [
        `check!(history)`,
        `def check!(history) do
  if length(history) > 50, do: raise(ArgumentError)
end`,
      ],
    },
  },
};
