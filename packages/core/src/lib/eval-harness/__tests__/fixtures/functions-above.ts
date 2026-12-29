/** Per language: a small product with a call, a function that asks it, and a test
 * of that function. `…` stands for the function, and for the text that the test
 * gives. */
interface Above {
  file: string;
  code: string;
  test: [string, string];
  more?: Record<string, string>;
  /** By what they do: they end with an empty text before the call. */
  ends: Record<string, string>;
  /** They come to the call with it. */
  goesOn: Record<string, string>;
}
export const ABOVE: Record<string, Above> = {
  Go: {
    file: 'ask/ask.go',
    code: `package ask

import "github.com/openai/openai-go"

func Ask(c openai.Client, text string) (string, error) {
	res, err := c.Responses.New(ctx, openai.Params{Input: text})
	if err != nil {
		return "", err
	}
	return res.OutputText(), nil
}

…
`,
    test: [
      'ask/ask_test.go',
      `package ask

import "testing"

func TestReply(t *testing.T) {
	if got := Reply(fake, "…"); got != "…" {
		t.Fatal(got)
	}
}
`,
    ],
    more: { 'go.mod': 'module example.com/x\n' },
    ends: {
      'a check before it': `func Reply(c openai.Client, text string) string {
	if text == "" {
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      'if around it': `func Reply(c openai.Client, text string) string {
	answer := "none"
	if text != "" {
		answer, _ = Ask(c, text)
	}
	return answer
}`,
      'a loop over its lines': `func Reply(c openai.Client, text string) string {
	var all []string
	for _, line := range strings.Fields(text) {
		answer, _ := Ask(c, line)
		all = append(all, answer)
	}
	return strings.Join(all, "")
}`,
      'a switch': `func Reply(c openai.Client, text string) string {
	switch text {
	case "":
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
      'a choice before it': `func Reply(c openai.Client, text string) string {
	switch {
	case text == "":
		return ""
	}
	answer, _ := Ask(c, text)
	return answer
}`,
    },
    goesOn: {
      'a default': `func Reply(c openai.Client, text string) string {
	if text == "" {
		text = "Hello"
	}
	answer, _ := Ask(c, text)
	return answer
}`,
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

    private String ask(String text) {
        return client.responses().create(paramsOf(text)).outputText();
    }

…
}
`,
    test: [
      'src/test/java/shop/AskerTest.java',
      `package shop;

class AskerTest {
    @Test
    void replies() {
        assertEquals("…".length(), new Asker(client).reply("…").length());
    }
}
`,
    ],
    ends: {
      'a check before it': `    public String reply(String text) {
        if (text.isBlank()) return "";
        return ask(text);
    }`,
      'a choice on one line': `    public String reply(String text) {
        return text.isBlank() ? "" : ask(text);
    }`,
      'an else': `    public String reply(String text) {
        if (text == null || text.isEmpty()) {
            log.info("no text");
        } else {
            return ask(text);
        }
        return "";
    }`,
      'a value of the class that may be missing': `    public String reply(String text) {
        Objects.requireNonNull(text);
        checkNotEmpty(text);
        return ask(text);
    }`,
      'a choice that it may take': `    public String reply(String text) {
        return strict || text.isEmpty() ? "" : ask(text);
    }`,
    },
    goesOn: {
      'only a check that it is there': `    public String reply(String text) {
        if (text != null) {
            return ask(text);
        }
        return "";
    }`,
      'a check of another value': `    public String reply(String text) {
        Objects.requireNonNull(text);
        if (cache.isEmpty()) {
            return ask(text);
        }
        return ask(cache.get(0) + text);
    }`,
      'a choice about something else': `    public String reply(String text) {
        return loud ? ask(text) : "";
    }`,
      'a choice about something else too': `    public String reply(String text) {
        return strict && text.isEmpty() ? "" : ask(text);
    }`,
    },
  },
  Kotlin: {
    file: 'src/main/kotlin/shop/Asker.kt',
    code: `package shop

import com.openai.client.OpenAIClient

class Asker(private val client: OpenAIClient) {
    private fun ask(text: String): String =
        client.responses().create(paramsOf(text)).outputText()

…
}
`,
    test: [
      'src/test/kotlin/shop/AskerTest.kt',
      `package shop

class AskerTest {
    @Test
    fun replies() {
        assertEquals("…".length, Asker(client).reply("…").length)
    }
}
`,
    ],
    ends: {
      'a check before it': `    fun reply(text: String): String {
        if (text.isBlank()) return ""
        return ask(text)
    }`,
      'a function of one line': `    fun reply(text: String) = if (text.isBlank()) "" else ask(text)`,
      'a when': `    fun reply(text: String): String = when {
        text.isEmpty() -> ""
        else -> ask(text)
    }`,
      'a takeIf': `    fun reply(text: String): String {
        val own = text.takeIf { it.isNotBlank() } ?: return ""
        return ask(own)
    }`,
      'an arm that it may take': `    fun reply(text: String): String = when {
        strict || text.isEmpty() -> ""
        else -> ask(text)
    }`,
    },
    goesOn: {
      'a default': `    fun reply(text: String): String {
        val own = text.ifBlank { "Hello" }
        return ask(own)
    }`,
      'a choice about something else too': `    fun reply(text: String) =
        if (strict && text.isBlank()) "" else ask(text)`,
      'an arm about something else too': `    fun reply(text: String): String = when {
        strict && text.isEmpty() -> ""
        else -> ask(text)
    }`,
    },
  },
  'C#': {
    file: 'src/Asker.cs',
    code: `using OpenAI.Chat;

namespace Shop;

public class Asker(ChatClient client)
{
    private async Task<string> AskAsync(string text)
    {
        ChatCompletion done = await client.CompleteChatAsync(text);
        return done.Content[0].Text;
    }

…
}
`,
    test: [
      'tests/AskerTests.cs',
      `using Shop;

public class AskerTests
{
    [Fact]
    public async Task Replies()
    {
        Assert.Equal("…".Length, (await new Asker(client).ReplyAsync("…")).Length);
    }
}
`,
    ],
    more: {
      'tests/Shop.Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk" />\n',
    },
    ends: {
      'a check before it': `    public async Task<string> ReplyAsync(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        return await AskAsync(text.Trim());
    }`,
      'an if around it': `    public async Task<string> ReplyAsync(string text)
    {
        var answer = "";
        if (!string.IsNullOrEmpty(text))
        {
            answer = await AskAsync(text);
        }
        return answer;
    }`,
      'a choice on one line': `    public async Task<string> ReplyAsync(string text) =>
        text.Length == 0 ? "" : await AskAsync(text);`,
    },
    goesOn: {
      'a check of its length': `    public async Task<string> ReplyAsync(string text)
    {
        if (text.Length > 4000)
        {
            throw new ArgumentException("too long");
        }
        return await AskAsync(text);
    }`,
      'a choice about something else': `    public async Task<string> ReplyAsync(string text)
    {
        return loud ? await AskAsync(text) : "";
    }`,
      'a choice about something else, without a wait': `    public Task<string> ReplyAsync(string text)
    {
        return loud ? AskAsync(text) : Task.FromResult("");
    }`,
    },
  },
  Ruby: {
    file: 'lib/asker.rb',
    code: `require "openai"

class Asker
  def ask(text)
    OpenAI::Client.new.chat(parameters: { messages: [{ role: "user", content: text }] })
  end

…
end
`,
    test: [
      'spec/asker_spec.rb',
      `require "asker"

RSpec.describe Asker do
  it "replies" do
    expect("…").to eq Asker.new.reply("…")
  end
end
`,
    ],
    ends: {
      'a check before it': `  def reply(text)
    return "" if text.empty?

    ask(text)
  end`,
      'a condition behind it': `  def reply(text)
    ask(text) unless text.empty?
  end`,
      'a choice on one line': `  def reply(text)
    text.strip.empty? ? "" : ask(text)
  end`,
      'an else': `  def reply(text)
    if text.blank?
      ""
    else
      ask(text)
    end
  end`,
    },
    goesOn: {
      'a check that it is there': `  def reply(text)
    ask(text) unless text.nil?
  end`,
      'a choice about something else too': `  def reply(text)
    strict && text.empty? ? "" : ask(text)
  end`,
      'a condition behind it about something else too': `  def reply(text)
    ask(text) unless strict && text.empty?
  end`,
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

    private function ask(string $text): string
    {
        return $this->client->chat()->create(['messages' => [['role' => 'user', 'content' => $text]]])->text;
    }

…
}
`,
    test: [
      'tests/AskerTest.php',
      `<?php

use App\\Asker;
use PHPUnit\\Framework\\TestCase;

class AskerTest extends TestCase
{
    public function testReply(): void
    {
        $this->assertSame('…', (new Asker($this->client))->reply('…'));
    }
}
`,
    ],
    more: {
      'phpunit.xml':
        '<phpunit><testsuites><testsuite name="a"><directory>tests</directory></testsuite></testsuites></phpunit>\n',
      'composer.json': '{ "autoload": { "psr-4": { "App\\\\": "src/" } } }\n',
    },
    ends: {
      'a check before it': `    public function reply(string $text): string
    {
        if ($text === '') {
            return '';
        }
        return $this->ask($text);
    }`,
      'a choice on one line': `    public function reply(string $text): string
    {
        return $text !== '' ? $this->ask($text) : '';
    }`,
      'an own check': `    public function reply(string $text): string
    {
        $this->validate($text);
        return $this->ask($text);
    }`,
      'the second of two conditions': `    public function reply(string $text): string
    {
        if ($this->off) {
            return 'off';
        } elseif ($text === '') {
            return '';
        }
        return $this->ask($text);
    }`,
    },
    goesOn: {
      'a log': `    public function reply(string $text): string
    {
        Log::info($text);
        return $this->ask($text);
    }`,
    },
  },
  Rust: {
    file: 'src/ask.rs',
    code: `use async_openai::Client;

pub async fn ask(client: &Client, text: &str) -> Result<String, Error> {
    let res = client.responses().create(request(text)).await?;
    Ok(res.output_text())
}

…
`,
    test: [
      'tests/ask.rs',
      `use shop::ask::reply;

#[tokio::test]
async fn replies() {
    assert_eq!("…", reply(&client(), "…").await.unwrap());
}
`,
    ],
    more: {
      'Cargo.toml': '[package]\nname = "shop"\n',
      'src/lib.rs': 'pub mod ask;\n',
    },
    ends: {
      'a check before it': `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    if text.trim().is_empty() {
        return Ok(String::new());
    }
    ask(client, text).await
}`,
      'an else': `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    if text.is_empty() {
        Ok(String::new())
    } else {
        ask(client, text).await
    }
}`,
      'a value of an if': `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let answer = if text.trim().is_empty() { String::new() } else { ask(client, text).await? };
    Ok(answer)
}`,
      'a match': `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    match text {
        "" => Ok(String::new()),
        _ => ask(client, text).await,
    }
}`,
      'a check with a question mark': `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let text = checked(text)?;
    ask(client, text).await
}`,
    },
    goesOn: {
      'a value made of it': `pub async fn reply(client: &Client, text: &str) -> Result<String, Error> {
    let prompt = format!("Reply to: {text}");
    ask(client, &prompt).await
}`,
    },
  },
  Swift: {
    file: 'Sources/App/Asker.swift',
    code: `import Foundation

struct Asker {
    func ask(_ text: String) async throws -> String {
        let url = URL(string: "https://api.openai.com/v1/responses")!
        let (data, _) = try await URLSession.shared.data(for: request(url, text))
        return String(decoding: data, as: UTF8.self)
    }

…
}
`,
    test: [
      'Tests/AppTests/AskerTests.swift',
      `@testable import App
final class AskerTests: XCTestCase {
    func testReply() async throws {
        let reply = try await Asker().reply(to: "…")
        XCTAssertEqual(reply, "…")
    }
}
`,
    ],
    more: {
      'Package.swift':
        'let package = Package(name: "App", targets: [.target(name: "App"), .testTarget(name: "AppTests")])\n',
    },
    ends: {
      'a check before it': `    func reply(to text: String) async throws -> String {
        guard !text.isEmpty else { return "" }
        return try await ask(text)
    }`,
      'a choice on one line': `    func reply(to text: String) async throws -> String {
        return text.isEmpty ? "" : try await ask(text)
    }`,
      'a check that throws': `    func reply(to text: String) async throws -> String {
        try validate(text)
        return try await ask(text)
    }`,
    },
    goesOn: {
      'a print': `    func reply(to text: String) async throws -> String {
        print(text)
        return try await ask(text)
    }`,
    },
  },
  Dart: {
    file: 'lib/asker.dart',
    code: `import 'package:http/http.dart' as http;

class Asker {
  Future<String> ask(String text) async {
    final res = await http.post(Uri.parse('https://api.openai.com/v1/responses'), body: text);
    return res.body;
  }

…
}
`,
    test: [
      'test/asker_test.dart',
      `import 'package:shop/asker.dart';
import 'package:test/test.dart';

void main() {
  test('replies', () async {
    expect('…', await Asker().reply('…'));
  });
}
`,
    ],
    more: { 'pubspec.yaml': 'name: shop\n' },
    ends: {
      'a check before it': `  Future<String> reply(String text) async {
    if (text.isEmpty) return '';
    return ask(text);
  }`,
      'a choice on one line': `  Future<String> reply(String text) async => text.isEmpty ? '' : await ask(text);`,
      'a check in a variable': `  Future<String> reply(String text) async {
    final own = text.trim();
    if (own.isEmpty) return '';
    return ask(own);
  }`,
    },
    goesOn: {
      'a check of the length': `  Future<String> reply(String text) async {
    if (text.length > 4000) return '';
    return ask(text);
  }`,
      'a choice about something else': `  Future<String> reply(String text) async {
    return loud ? ask(text) : '';
  }`,
    },
  },
  Elixir: {
    file: 'lib/shop/ask.ex',
    code: `defmodule Shop.Ask do
  def ask(text) do
    res = Req.post!("https://api.openai.com/v1/responses", json: %{input: text})
    res.body["output_text"]
  end

…
end
`,
    test: [
      'test/shop/ask_test.exs',
      `defmodule Shop.AskTest do
  use ExUnit.Case

  test "replies" do
    assert "…" == Shop.Ask.reply("…")
  end
end
`,
    ],
    ends: {
      'a check before it': `  def reply(text) do
    if text == "", do: raise(ArgumentError)
    ask(text)
  end`,
      'an else on one line': `  def reply(text) do
    if text == "", do: "", else: ask(text)
  end`,
      'a case': `  def reply(text) do
    case String.trim(text) do
      "" -> ""
      own -> ask(own)
    end
  end`,
      'a cond': `  def reply(text) do
    cond do
      String.length(text) == 0 -> ""
      true -> ask(text)
    end
  end`,
      'a with': `  def reply(text) do
    with {:ok, own} <- checked(text) do
      ask(own)
    end
  end`,
    },
    goesOn: {
      'a value made of it': `  def reply(text) do
    prompt = "Reply to: #{text}"
    ask(prompt)
  end`,
      'a choice about something else too': `  def reply(text) do
    if strict?() and text == "", do: "", else: ask(text)
  end`,
      'an arm about something else too': `  def reply(text) do
    cond do
      strict?() and text == "" -> ""
      true -> ask(text)
    end
  end`,
    },
  },
};
