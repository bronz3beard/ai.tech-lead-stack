/** One AI call per language, from the SDK rules of `ai-rules.ts`. */
export const CALLS: [string, string, string, string, string][] = [
  // language, file, code, test file, the command that runs the tests
  [
    'Python',
    'app/ask.py',
    'from openai import OpenAI\nc = OpenAI()\ndef ask(q):\n    r = c.responses.create(model="m", input=q)\n    open("a.txt", "w").write(r.output_text)\n',
    'tests/test_ask.py',
    'pytest',
  ],
  [
    'Go',
    'ask/ask.go',
    'package ask\n\nimport "github.com/openai/openai-go"\n\nfunc Ask(c openai.Client) { c.Responses.New(nil) }\n',
    'ask/ask_test.go',
    'go test ./...',
  ],
  [
    'Java',
    'src/main/java/Ask.java',
    'import com.openai.client.OpenAIClient;\nclass Ask { void ask(OpenAIClient c) { c.responses().create(null); } }\n',
    'src/test/java/AskTest.java',
    './gradlew test',
  ],
  [
    'Kotlin',
    'src/main/kotlin/Ask.kt',
    'import com.openai.client.OpenAIClient\nfun ask(c: OpenAIClient) = c.responses().create(null)\n',
    'src/test/kotlin/AskTest.kt',
    'mvn -B verify',
  ],
  [
    'C#',
    'src/Ask.cs',
    'using OpenAI.Chat;\nclass Ask { void Go(ChatClient c) { c.CompleteChat("q"); } }\n',
    'tests/AskTests.cs',
    'dotnet test',
  ],
  [
    'Ruby',
    'lib/ask.rb',
    'require "openai"\ndef ask(c) = c.responses.create(input: "q")\n',
    'spec/ask_spec.rb',
    'bundle exec rspec',
  ],
  [
    'PHP',
    'src/Ask.php',
    '<?php\nuse OpenAI\\Client;\nfunction ask($c) { return $c->responses()->create([]); }\n',
    'tests/AskTest.php',
    'vendor/bin/phpunit',
  ],
  [
    'Rust',
    'src/ask.rs',
    'use async_openai::Client;\nasync fn ask(c: Client) { c.responses().create(r).await; }\n',
    'tests/ask.rs',
    'cargo test',
  ],
];
