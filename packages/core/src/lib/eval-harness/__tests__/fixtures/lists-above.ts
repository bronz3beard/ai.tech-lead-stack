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
    },
    goesOn: {
      'a loop': 'for (String text : history) {\n  params.add(text);\n}',
      'a value that a library makes of it':
        'String before = mapper.writeValueAsString(history);\nparams.add(before);',
      'a budget': 'if (tokens.count(history) > MAX) throw new TooLong();',
      'a library that gets it': 'Collections.unmodifiableList(history);',
      'a check that it is there': 'Objects.requireNonNull(history);',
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
    },
    goesOn: {
      'a loop': 'for (text in history) {\n  messages.add(text)\n}',
      'a value of a library': 'messages.add(Json.encodeToString(history))',
      'a budget': 'require(tokens(history) <= MAX) { "too long" }',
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
    },
    goesOn: {
      'a loop':
        'foreach (var text in history)\n{\n  messages.Add(new UserChatMessage(text));\n}',
      'a function that gets it': 'AddHistory(messages, history);',
      'a budget': 'if (Tokens.Count(history) > Max) throw new TooLong();',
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
    },
    goesOn: {
      'a loop': 'for text in history\n  messages << text\nend',
      'a block': 'history.each do |text|\n  messages << text\nend',
      'a budget': 'raise TooLong if tokens(history) > MAX',
      'a function that gets it': 'remember(history)',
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
    },
    goesOn: {
      'a loop': 'foreach ($history as $text) {\n  $messages[] = $text;\n}',
      'a budget':
        'if ($this->tokens($history) > self::MAX) throw new TooLong();',
      'a function that gets it': '$this->remember($history);',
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
    },
    goesOn: {
      'a loop': 'for text in history {\n  messages.push(text.clone());\n}',
      'a value of a library':
        'let before = serde_json::to_string(history)?;\nmessages.push(before);',
      'a budget': 'if tokens(history) > MAX { return Err(Error::TooLong); }',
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
    },
    goesOn: {
      'a loop': 'for text in history {\n  messages.append(text)\n}',
      'a value of a library':
        'let before = try JSONEncoder().encode(history)\nmessages.append(text(before))',
      'a value that may be missing':
        'guard let before = try? JSONEncoder().encode(history) else { return "" }',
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
    },
    goesOn: {
      'a loop': 'for (final text in history) {\n  messages.add(text);\n}',
      'a budget': 'if (tokens(history) > max) throw TooLong();',
      'a value of a library': 'messages.add(jsonEncode(history));',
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
    },
    goesOn: {
      'a loop': 'for text <- history do\n  IO.puts(text)\nend',
      'a budget': 'if tokens(history) > @max, do: raise(ArgumentError)',
      'a value of a library': 'before = Jason.encode!(history)',
    },
  },
};
