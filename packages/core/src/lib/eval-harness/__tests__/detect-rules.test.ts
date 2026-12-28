import path from 'node:path';

import { AI_RULES } from '../../stack/ai-rules';
import { LANGUAGES } from '../../stack/stack';
import { detectUnparsed } from '../detect-rules';

/** `callee provider/locality line` per touchpoint. */
const found = (file: string, text: string) =>
  detectUnparsed({ file, text }).touchpoints.map(
    (t) => `${t.callee} ${t.provider.name}/${t.provider.locality} ${t.line}`
  );

/** Each file has one cloud call, one local call, one call in a comment and
 * one in a string; only the first two may match. */
const FIXTURES: [string, string, string[]][] = [
  [
    'a.py',
    `from openai import OpenAI
import ollama
client = OpenAI()
client.responses.create(model="gpt-6.2-sol", input="hi")
ollama.chat(model="gemma3:4b")
# client.responses.create(model="x")
note = "client.responses.create(model)"
"""docs: ollama.chat(model) at http://localhost:11434/api/chat"""
`,
    ['responses.create openai/cloud 4', 'chat ollama/local 5'],
  ],
  [
    'a.go',
    `package main
import (
	"github.com/openai/openai-go/v3"
	"net/http"
)
func main() {
	client.Chat.Completions.New(ctx, params)
	http.Post("http://localhost:11434/api/chat", "application/json", body)
	// client.Chat.Completions.New(ctx, params)
	s := \`client.Chat.Completions.New(ctx, params)
	http.Post("http://localhost:11434/api/chat")\`
}
`,
    ['Chat.Completions.New openai/cloud 7', 'endpoint ollama/local 8'],
  ],
  [
    'A.java',
    `import com.anthropic.client.AnthropicClient;
import dev.langchain4j.model.ollama.OllamaChatModel;
class A {
  void go() {
    client.messages()
        .create(params);
    model.chat("hi");
    /* client.messages().create(params); */
    String s = "client.messages().create(params)";
  }
}
`,
    ['messages.create anthropic/cloud 6', 'chat ollama/local 7'],
  ],
  [
    'A.cs',
    `using OpenAI.Chat;
using OllamaSharp;
var c = await client.CompleteChatAsync("Say hi");
await foreach (var s in ollama.GenerateAsync("hi")) {}
// client.CompleteChat("x");
var t = "client.CompleteChat(x)";
`,
    ['CompleteChat openai/cloud 3', 'GenerateAsync ollama/local 4'],
  ],
  [
    'a.rb',
    `require "anthropic"
anthropic.messages.create(model: "claude-opus-5-6")
Net::HTTP.post(URI("http://127.0.0.1:11434/api/generate"), body)
# anthropic.messages.create(model: "x")
puts "anthropic.messages.create(model)"
`,
    ['messages.create anthropic/cloud 2', 'endpoint ollama/local 3'],
  ],
  [
    'a.php',
    `<?php
$client = OpenAI::client($key);
$client->chat()->create(['model' => 'gpt-6.2-sol']);
$http->post('http://localhost:11434/api/chat');
# $client->chat()->create([]);
echo '$client->chat()->create([])';
`,
    ['chat.create openai/cloud 3', 'endpoint ollama/local 4'],
  ],
  [
    'a.rs',
    `use async_openai::Client;
use ollama_rs::Ollama;
async fn go<'a>(x: &'a str) {
    let c = '"';
    client.chat()
        .create(request).await?;
    ollama.generate(GenerationRequest::new(model, prompt)).await;
    // ollama.generate(x)
    let s = r#"ollama.generate("x")"#;
}
`,
    ['chat.create openai/cloud 6', 'generate ollama/local 7'],
  ],
  [
    'a.lua',
    `local http = require("socket.http")
http.request("https://api.openai.com/v1/responses", body)
http.request("http://localhost:11434/api/chat", body)
-- http.request("https://api.openai.com/v1/responses")
print("http.request('https://api.openai.com/v1/responses')")
--[[ http.request("http://localhost:11434/api/chat") ]]
`,
    ['endpoint openai/cloud 2', 'endpoint ollama/local 3'],
  ],
];

describe('detectUnparsed', () => {
  it.each(FIXTURES)(
    '%s: only the two real calls match',
    (file, text, expected) => {
      expect(found(file, text)).toEqual(expected);
    }
  );

  it('needs the import, so another library with the same call is no match', () => {
    expect(found('a.py', 'client.messages.create(body="hi")\n')).toEqual([]);
  });

  it('sees a package imported after another on one line', () => {
    const text = 'import os, anthropic\nc.messages.create(model=MODEL)\n';
    expect(found('a.py', text)).toEqual(['messages.create anthropic/cloud 2']);
  });

  it('follows names imported from the package, not a function of that name', () => {
    const text = `from ollama import (
    chat as ask,
)
def ask(x): pass
ask(model="gemma3:4b")
other.ask(1)
`;
    const { touchpoints } = detectUnparsed({ file: 'a.py', text });
    expect(touchpoints.map((t) => [t.callee, t.line, t.modelId])).toEqual([
      ['chat', 5, 'gemma3:4b'],
    ]);
  });

  it('names an imported AI package when no known call form is there', () => {
    const text = 'import anthropic\nfrom langchain_openai import ChatOpenAI\n';
    expect(detectUnparsed({ file: 'a.py', text })).toEqual({
      touchpoints: [],
      unmatched: ['anthropic', 'langchain'],
    });
  });

  it('keeps an address given to a client apart from a call of its own', () => {
    const call = 'client.responses.create(input="hi")\n';
    const local = `import openai\nclient = openai.OpenAI(base_url="http://localhost:11434/v1")\n${call}`;
    const { touchpoints } = detectUnparsed({ file: 'a.py', text: local });
    expect(touchpoints).toHaveLength(1);
    expect(touchpoints[0].provider).toMatchObject({
      locality: 'dynamic',
      candidates: [
        { name: 'ollama', locality: 'local' },
        { name: 'openai', locality: 'cloud' },
      ],
    });
    const other = `import openai\nclient = openai.OpenAI(base_url=URL)\n${call}`;
    expect(found('a.py', other)).toEqual([
      'responses.create openai-compatible/unknown 3',
    ]);
  });

  it.each([
    [
      'Anthropic',
      'import anthropic\nc = anthropic.Anthropic(base_url="http://localhost:11434")\nc.messages.create(model="qwen3:8b")\n',
    ],
    [
      'litellm',
      'import litellm\nlitellm.completion(model="ollama/llama3", api_base="http://localhost:11434")\n',
    ],
    [
      'an address in a constant',
      'import openai\nURL = "http://localhost:11434/v1"\nc = openai.OpenAI(base_url=URL)\nc.responses.create(input="x")\n',
    ],
    [
      'an address on its own line',
      'import openai\nc = openai.OpenAI(\n  base_url=os.getenv(\n    "U", "http://localhost:11434/v1"\n  )\n)\nc.responses.create(input="x")\n',
    ],
  ])('one call that may be local: %s', (_label, text) => {
    const { touchpoints } = detectUnparsed({ file: 'a.py', text });
    expect(touchpoints).toHaveLength(1);
    expect(touchpoints[0].provider.locality).toBe('dynamic');
    expect(touchpoints[0].provider.candidates).toContainEqual({
      name: 'ollama',
      locality: 'local',
    });
  });

  it('keeps a raw call to another provider next to an SDK call', () => {
    const text = `import openai
client.responses.create(input="x")
endpoint = "https://api.anthropic.com/v1/messages"
requests.post(endpoint)
`;
    expect(found('a.py', text)).toEqual([
      'responses.create openai/cloud 2',
      'endpoint anthropic/cloud 3',
    ]);
  });

  it('leaves a cloud call cloud when the file has its own Ollama client', () => {
    const text = `import openai, ollama
o = ollama.Client(host="http://localhost:11434")
o.chat(model="m")
client.responses.create(input="x")
`;
    expect(found('a.py', text)).toEqual([
      'chat ollama/local 3',
      'responses.create openai/cloud 4',
    ]);
  });

  it('keeps the address of one provider’s client from another’s calls', () => {
    const own =
      'a = Anthropic(\n  api_key=key(),\n  base_url="https://api.anthropic.com")\n';
    const calls =
      'a.messages.create(model="m")\no.chat.completions.create(model="m")\n';
    const file = (o: string) =>
      `from anthropic import Anthropic\nfrom openai import OpenAI\n${own}${o}${calls}`;
    expect(found('a.py', file('o = OpenAI()\n'))).toEqual([
      'messages.create anthropic/cloud 7',
      'chat.completions.create openai/cloud 8',
    ]);
    expect(found('a.py', file('o = OpenAI(base_url=URL)\n'))[1]).toBe(
      'chat.completions.create openai-compatible/unknown 8'
    );
    const compatible = file(
      'o = OpenAI(base_url="https://api.anthropic.com/v1/")\n'
    );
    expect(found('a.py', compatible)[1]).toBe(
      'chat.completions.create unknown/dynamic 8'
    );
  });

  it.each([
    'https://api.anthropic.com/v1/',
    'https://generativelanguage.googleapis.com/v1beta/openai/',
  ])('counts an OpenAI client pointed at %s once', (url) => {
    const text = `from openai import OpenAI\nc = OpenAI(base_url="${url}")\nc.chat.completions.create(model="m")\n`;
    expect(found('a.py', text)).toEqual([
      'chat.completions.create unknown/dynamic 3',
    ]);
  });

  it.each(AI_RULES.filter((r) => r.language === 'go'))(
    'takes the dots in $package literally',
    ({ package: name, imports }) => {
      const path = name === 'github.com/ollama/ollama' ? `${name}/api` : name;
      expect(imports.test(`"${path}"`)).toBe(true);
      for (const [i, c] of [...path].entries())
        if (c === '.')
          expect(
            imports.test(`"${path.slice(0, i)}x${path.slice(i + 1)}"`)
          ).toBe(false);
    }
  );

  it('reads the address of its own client in Go and .NET', () => {
    const go = `import (
	"github.com/anthropics/anthropic-sdk-go"
	"github.com/openai/openai-go/v3"
)
a := anthropic.NewClient(option.WithBaseURL("https://api.anthropic.com"))
a.Messages.New(ctx, p)
o.Chat.Completions.New(ctx, p)
`;
    expect(found('a.go', go)).toEqual([
      'Messages.New anthropic/cloud 6',
      'Chat.Completions.New openai/cloud 7',
    ]);
    const net = `using OpenAI;
using Anthropic;
var o = new OpenAIClient(key, new OpenAIClientOptions { Endpoint = new Uri("https://api.openai.com/v1") });
o.CompleteChat("x");
a.Messages.Create(p);
`;
    expect(found('A.cs', net)).toEqual([
      'CompleteChat openai/cloud 4',
      'Messages.Create anthropic/cloud 5',
    ]);
  });

  it('is not cloud when one of two addresses cannot be read', () => {
    const file = (url: string) =>
      `from openai import OpenAI\na = OpenAI(base_url="https://api.openai.com/v1")\nb = OpenAI(base_url=${url})\nb.responses.create(input="x")\n`;
    expect(found('a.py', file('LOCAL_URL'))).toEqual([
      'responses.create openai-compatible/unknown 4',
    ]);
    expect(found('a.py', file('None'))).toEqual([
      'responses.create openai/cloud 4',
    ]);
    const held =
      'from openai import OpenAI\nbase_url = "https://api.openai.com/v1"\nOpenAI(base_url=base_url).responses.create(input="x")\n';
    expect(found('a.py', held)).toEqual(['responses.create openai/cloud 3']);
  });

  it('does not call a .NET client with its own endpoint cloud', () => {
    const text = `using OpenAI;
var o = new OpenAIClientOptions { Endpoint = new Uri(url) };
client.CompleteChat("x");
`;
    expect(found('A.cs', text)).toEqual([
      'CompleteChat openai-compatible/unknown 3',
    ]);
  });

  it('names an imported package with no known call next to one that has', () => {
    const text = `import openai, anthropic
client.responses.create(input="x")
anthropic.Anthropic().beta.messages.batches.create(requests=r)
`;
    expect(detectUnparsed({ file: 'a.py', text }).unmatched).toEqual([
      'anthropic',
    ]);
  });

  it.each([
    [
      'a Rails service without require',
      'a.rb',
      'client = OpenAI::Client.new\nclient.chat(parameters: {})\n',
      ['chat openai/cloud 2'],
    ],
    [
      'the Laravel facade',
      'a.php',
      '<?php\nuse OpenAI\\Laravel\\Facades\\OpenAI;\nOpenAI::chat()->create([]);\n',
      ['chat.create openai/cloud 3'],
    ],
    [
      'a Ruby block comment',
      'a.rb',
      'require "anthropic"\n=begin\na.messages.create(x)\n=end\nb.messages.create(x)\n',
      ['messages.create anthropic/cloud 5'],
    ],
    [
      'a Python comment without a space',
      'a.py',
      'import anthropic\ny = 1# a.messages.create(x)\n',
      [],
    ],
    [
      'a Gemini URL built with +',
      'a.py',
      'post("https://generativelanguage.googleapis.com/v1beta/models/" + m + ":generateContent")\n',
      ['endpoint google/cloud 1'],
    ],
    [
      'a Vue template literal',
      'a.vue',
      '<script>fetch(`https://api.openai.com/v1/chat/completions`)</script>\n',
      ['endpoint openai/cloud 1'],
    ],
    [
      'a call after a Rust string that spans lines',
      'a.rs',
      'use ollama_rs::Ollama;\nlet s = "watch:\n  src/*";\nollama.generate(r).await;\n',
      ['generate ollama/local 4'],
    ],
    [
      'a Ruby block comment on the first line',
      'a.rb',
      '=begin\nrequire "openai"\na.chat(parameters: {})\n=end\n',
      [],
    ],
    [
      'a call after a Ruby regex with a quote',
      'a.rb',
      'require "openai"\nt.gsub(/"/, "")\nc.chat(parameters: {})\n',
      ['chat openai/cloud 3'],
    ],
    [
      'a call after a Ruby heredoc with a quote',
      'a.rb',
      'require "openai"\np = <<~P\n  Cut a 5" pipe.\nP\nc.chat(parameters: {})\n',
      ['chat openai/cloud 5'],
    ],
    [
      'a call after a PHP heredoc with a quote',
      'a.php',
      '<?php\n$c = OpenAI::client($k);\n$p = <<<P\nCut a 5" pipe.\nP;\n$c->chat()->create([]);\n',
      ['chat.create openai/cloud 6'],
    ],
    [
      'a call after a Rust raw string that ends in a backslash',
      'a.rs',
      'use ollama_rs::Ollama;\nlet d = r"C:\\data\\"; ollama.generate(r).await;\n',
      ['generate ollama/local 2'],
    ],
    [
      'a call after a C# verbatim string with doubled quotes',
      'A.cs',
      'using OllamaSharp;\nvar s = @"{""a"": 1}\n/* x";\no.GenerateAsync(p); /* y */\n',
      ['GenerateAsync ollama/local 4'],
    ],
    [
      'a call after an interpolated C# verbatim string',
      'A.cs',
      'using OllamaSharp;\nvar s = @$"a\n/* x";\no.GenerateAsync(p); /* y */\n',
      ['GenerateAsync ollama/local 4'],
    ],
    [
      'a call after a C# verbatim string',
      'A.cs',
      'using OllamaSharp;\nvar s = @"C:\\\n/* x";\no.GenerateAsync(p);\n',
      ['GenerateAsync ollama/local 4'],
    ],
  ])('reads %s', (_label, file, text, expected) => {
    expect(found(file, text)).toEqual(expected);
  });

  it.each<[string, string, string, string, string[]]>([
    [
      'openai-kotlin',
      'Ask.kt',
      'import com.aallam.openai.client.OpenAI\n',
      'openAI.chatCompletion(request)\nopenAI.chatCompletions(request)\nopenAI.embeddings(\n  request = r)\n',
      ['chatCompletion 2', 'chatCompletions 3', 'embeddings 4'],
    ],
    [
      'OpenAI of MacPaw',
      'Ask.swift',
      'import Foundation\nimport OpenAI\n',
      'try await openAI.chats(query: query)\nopenAI.chatsStream(query: query)\nclient.responses.createResponse(query: query)\nopenAI.embeddings(query: query)\n',
      [
        'chats 3',
        'chatsStream 4',
        'responses.createResponse 5',
        'embeddings 6',
      ],
    ],
    [
      'dart_openai',
      'ask.dart',
      "import 'package:dart_openai/dart_openai.dart';\n",
      'await OpenAI.instance.chat.create(model: m);\nclient.chat.createStream(model: m);\nclient.responses.createStream(model: m);\nclient.embedding.create(model: m);\n',
      [
        'chat.create 2',
        'chat.create 3',
        'responses.create 4',
        'embedding.create 5',
      ],
    ],
    [
      'openai of Elixir',
      'ask.ex',
      'defmodule Shop.Ask do\n',
      'OpenAI.chat_completion(model: m)\nparams |> OpenAI.embeddings()\n',
      ['OpenAI.chat_completion 2', 'OpenAI.embeddings 3'],
    ],
    [
      'openai_ex',
      'ask.ex',
      'alias OpenaiEx.Chat\nalias OpenaiEx.{Embeddings, Responses}\n',
      'openai |> Chat.Completions.create(req)\nOpenaiEx.Chat.Completions.create(openai, req)\nResponses.create!(openai, req, stream: true)\nEmbeddings.create(openai, req)\n',
      [
        'Chat.Completions.create 3',
        'OpenaiEx.Chat.Completions.create 4',
        'Responses.create! 5',
        'Embeddings.create 6',
      ],
    ],
  ])(
    'reads the calls of %s, and none without it',
    (_, file, top, calls, expected) => {
      const { touchpoints } = detectUnparsed({ file, text: top + calls });
      expect(touchpoints.map((t) => `${t.callee} ${t.line}`)).toEqual(expected);
      expect(touchpoints.map((t) => [t.provider.name, t.class])).toEqual(
        expected.map((call) => [
          'openai',
          /embed/i.test(call) ? 'embedding' : 'text-generation',
        ])
      );
      // The same words of code that has nothing to do with the SDK.
      const own = calls
        .replace(/\bOpenAI\./g, 'Shop.OpenAI.')
        .replaceAll('OpenaiEx.', 'Shop.');
      expect(found(file, `// import OpenAI\n${own}`)).toEqual([]);
    }
  );
  it.each([
    'alias Shop.OpenAI\n',
    'alias Shop.{Asker,\n  OpenAI}\n',
    'alias Shop.Client, as: OpenAI\n',
    'defmodule OpenAI do\n',
  ])('takes no module of the project for the one of the SDK: %j', (top) => {
    const call = 'OpenAI.chat_completion(model: m)\n';
    expect(found('ask.ex', top + call)).toEqual([]);
    expect(found('ask.ex', `alias Shop.OpenAIUser\n${call}`)).toEqual([
      'OpenAI.chat_completion openai/cloud 2',
    ]);
  });
  it('takes no `Responses` of the project for the one of openai_ex', () => {
    const text =
      'client = OpenaiEx.new(key)\nShop.Responses.create(client)\nMyResponses.create(x)\n';
    expect(detectUnparsed({ file: 'a.ex', text })).toEqual({
      touchpoints: [],
      unmatched: ['openai_ex'],
    });
  });

  it.each<[string, string, string, string[]]>([
    [
      'a `Responses` of the project, next to a string with the name',
      'alias Shop.Surveys.Responses\n@provider "OpenaiEx"\n',
      'Responses.create(a)\n',
      [],
    ],
    [
      'a `Responses` of the project, next to another module of openai_ex',
      'alias OpenaiEx.Chat\nalias Shop.Surveys.Responses\n',
      'Responses.create(a)\n',
      ['openai_ex'],
    ],
    [
      'a method of something else, next to a message of openai-kotlin',
      'import com.aallam.openai.api.chat.ChatMessage\n',
      'store.embeddings(q)\n',
      ['com.aallam.openai:openai-client'],
    ],
  ])('takes for no call: %s', (_, top, call, unmatched) => {
    const file = top.startsWith('import') ? 'A.kt' : 'a.ex';
    expect(detectUnparsed({ file, text: top + call })).toEqual({
      touchpoints: [],
      unmatched,
    });
  });
  it.each([
    [
      'A.kt',
      'import com.aallam.openai.api.embedding.EmbeddingRequest\nai.embeddings(EmbeddingRequest(m, q))\n',
      'embeddings',
    ],
    [
      'a.ex',
      'alias OpenaiEx.{\n  Chat,\n  Responses\n}\nResponses.create(ai, r)\n',
      'Responses.create',
    ],
  ])('names a package once that has a call in %s', (file, text, callee) => {
    const { touchpoints, unmatched } = detectUnparsed({ file, text });
    expect(touchpoints.map((t) => t.callee)).toEqual([callee]);
    expect(unmatched).toEqual([]);
  });

  it('gives one call claimed by two SDKs both providers as candidates', () => {
    const text = `import dev.langchain4j.model.ollama.OllamaChatModel;
import dev.langchain4j.model.openai.OpenAiChatModel;
class A { String s = model.chat("hi"); }`;
    const { touchpoints } = detectUnparsed({ file: 'A.java', text });
    expect(touchpoints.map((t) => t.provider.candidates?.length)).toEqual([2]);
  });
});

/** One line as the package's own documentation writes it, and its name. */
const NO_RULES: [string, string, string][] = [
  ['a.py', 'import google.generativeai as genai', 'google-generativeai'],
  ['a.py', 'from langchain_openai import ChatOpenAI', 'langchain'],
  ['a.py', 'from langgraph.graph import StateGraph, START', 'langgraph'],
  ['a.py', 'from llama_index.core.llms import LLM', 'llama-index'],
  ['a.py', 'from pydantic_ai import Agent', 'pydantic-ai'],
  ['a.py', 'from semantic_kernel import Kernel', 'semantic-kernel'],
  ['a.py', 'from agent_framework import Agent', 'agent-framework'],
  ['a.py', 'from crewai import Crew, Agent, Task', 'crewai'],
  ['a.py', 'from haystack import Pipeline, Document', 'haystack-ai'],
  [
    'a.py',
    'from haystack.components.generators.chat import OpenAIChatGenerator',
    'haystack-ai',
  ],
  ['a.py', 'import dspy', 'dspy'],
  ['a.py', 'from autogen_agentchat.agents import AssistantAgent', 'autogen'],
  ['a.py', 'from agno.agent import Agent', 'agno'],
  ['a.py', 'from smolagents import CodeAgent', 'smolagents'],
  ['a.py', 'c = instructor.from_provider("openai/gpt-6")', 'instructor'],
  ['a.py', 'from agents import (\n  Agent,\n  Runner,\n)', 'openai-agents'],
  ['a.py', 'from claude_agent_sdk import query', 'claude-agent-sdk'],
  ['a.py', 'from google.adk import Agent', 'google-adk'],
  ['a.py', 'import vertexai', 'google-cloud-aiplatform'],
  ['a.py', 'from strands import Agent', 'strands-agents'],
  ['a.py', 'from mistralai.client import Mistral', 'mistralai'],
  ['a.py', 'import cohere', 'cohere'],
  ['a.py', 'from groq import Groq', 'groq'],
  ['a.py', 'from together import Together', 'together'],
  ['a.py', 'from xai_sdk import Client', 'xai-sdk'],
  ['a.py', 'from azure.ai.inference import X', 'azure-ai-inference'],
  ['a.py', 'from huggingface_hub import InferenceClient', 'huggingface_hub'],
  ['a.py', 'from llama_cpp import Llama', 'llama-cpp-python'],
  ['a.py', 'c = boto3.client("bedrock-runtime")', 'boto3 bedrock-runtime'],
  ['a.go', '\t"github.com/tmc/langchaingo/llms"', 'github.com/tmc/langchaingo'],
  [
    'a.go',
    'import "github.com/firebase/genkit/go/ai"',
    'github.com/firebase/genkit/go',
  ],
  ['a.go', '"github.com/cloudwego/eino/schema"', 'github.com/cloudwego/eino'],
  [
    'a.go',
    '"github.com/cloudwego/eino-ext/components/model/openai"',
    'github.com/cloudwego/eino',
  ],
  ['a.go', '"google.golang.org/adk/v2/agent"', 'google.golang.org/adk'],
  [
    'a.go',
    '"github.com/google/generative-ai-go/genai"',
    'github.com/google/generative-ai-go',
  ],
  [
    'a.go',
    '"cloud.google.com/go/vertexai/genai"',
    'cloud.google.com/go/vertexai/genai',
  ],
  [
    'a.go',
    'c "github.com/cohere-ai/cohere-go/v2/client"',
    'github.com/cohere-ai/cohere-go',
  ],
  [
    'a.go',
    '"github.com/aws/aws-sdk-go-v2/service/bedrockruntime"',
    'github.com/aws/aws-sdk-go-v2/service/bedrockruntime',
  ],
  [
    'A.java',
    'import org.springframework.ai.chat.client.ChatClient;',
    'org.springframework.ai',
  ],
  ['A.java', 'import dev.langchain4j.service.AiServices;', 'dev.langchain4j'],
  [
    'A.java',
    'import io.quarkiverse.langchain4j.RegisterAiService;',
    'io.quarkiverse.langchain4j',
  ],
  [
    'A.java',
    'import com.microsoft.semantickernel.Kernel;',
    'com.microsoft.semantickernel',
  ],
  ['A.kt', 'import ai.koog.agents.core.agent.AIAgent', 'ai.koog'],
  ['A.java', 'import com.google.adk.agents.LlmAgent;', 'com.google.adk'],
  [
    'A.java',
    'import com.embabel.agent.api.annotation.Agent;',
    'com.embabel.agent',
  ],
  ['A.java', 'import com.azure.ai.openai.OpenAIClient;', 'com.azure.ai.openai'],
  [
    'A.java',
    'import com.google.cloud.vertexai.VertexAI;',
    'com.google.cloud.vertexai',
  ],
  ['A.java', 'import io.github.ollama4j.Ollama;', 'io.github.ollama4j'],
  [
    'A.java',
    'import software.amazon.awssdk.services.bedrockruntime.BedrockRuntimeClient;',
    'software.amazon.awssdk.services.bedrockruntime',
  ],
  ['A.cs', 'using Microsoft.Extensions.AI;', 'Microsoft.Extensions.AI'],
  [
    'A.cs',
    'using Microsoft.SemanticKernel.Agents;',
    'Microsoft.SemanticKernel',
  ],
  ['A.cs', 'using Microsoft.Agents.AI;', 'Microsoft.Agents.AI'],
  ['A.cs', 'using Amazon.BedrockRuntime;', 'Amazon.BedrockRuntime'],
  ['A.cs', 'using LLama.Common;', 'LLamaSharp'],
  ['a.rb', 'chat = RubyLLM.chat', 'ruby_llm'],
  ['a.rb', 'require "langchain"', 'langchainrb'],
  ['a.rb', 'llm = Langchain::LLM::OpenAI.new(api_key: k)', 'langchainrb'],
  ['a.rb', 'c = Aws::BedrockRuntime::Client.new', 'aws-sdk-bedrockruntime'],
  ['a.php', 'use Prism\\Prism\\Facades\\Prism;', 'prism-php/prism'],
  ['a.php', 'use LLPhant\\Chat\\OpenAIChat;', 'theodo-group/llphant'],
  ['a.php', 'use NeuronAI\\Agent\\Agent;', 'neuron-core/neuron-ai'],
  ['a.php', 'use Laravel\\Ai\\Ai;', 'laravel/ai'],
  ['a.php', 'use Symfony\\AI\\Agent\\Agent;', 'symfony/ai'],
  ['a.php', '$client = Gemini::client($key);', 'google-gemini-php/client'],
  [
    'a.php',
    'use Aws\\BedrockRuntime\\BedrockRuntimeClient;',
    'aws/aws-sdk-php BedrockRuntime',
  ],
  ['a.rs', 'use rig::providers::openai::{self, OpenAI};', 'rig'],
  ['a.rs', 'use rig::{prelude::*, tool::Tool};', 'rig'],
  ['a.rs', 'use genai::chat::{ChatMessage, ChatRequest};', 'genai'],
  ['a.rs', 'use langchain_rust::{chain::Chain};', 'langchain-rust'],
  ['a.rs', 'use mistralrs::{ModelBuilder, TextMessages};', 'mistralrs'],
  ['a.rs', 'use aws_sdk_bedrockruntime as bedrock;', 'aws-sdk-bedrockruntime'],
  ['a.swift', 'import FoundationModels', 'FoundationModels'],
  ['a.swift', 'import FirebaseAILogic', 'FirebaseAILogic'],
  ['a.swift', 'import SwiftOpenAI', 'SwiftOpenAI'],
  ['a.swift', 'import SwiftAnthropic', 'SwiftAnthropic'],
  ['a.swift', 'import MLXLLM', 'MLXLLM'],
  ['a.swift', 'import AnyLanguageModel', 'AnyLanguageModel'],
  ['a.dart', "import 'package:langchain/langchain.dart';", 'langchain'],
  [
    'a.dart',
    "import 'package:langchain_openai/langchain_openai.dart';",
    'langchain',
  ],
  ['a.dart', "import 'package:firebase_ai/firebase_ai.dart';", 'firebase_ai'],
  [
    'a.dart',
    "import 'package:google_generative_ai/google_generative_ai.dart';",
    'google_generative_ai',
  ],
  [
    'a.dart',
    "import 'package:googleai_dart/googleai_dart.dart';",
    'googleai_dart',
  ],
  ['a.dart', "import 'package:openai_dart/openai_dart.dart';", 'openai_dart'],
  [
    'a.dart',
    "import 'package:anthropic_sdk_dart/anthropic_sdk_dart.dart';",
    'anthropic_sdk_dart',
  ],
  ['a.dart', "import 'package:ollama_dart/ollama_dart.dart';", 'ollama_dart'],
  ['a.ex', 'alias LangChain.Chains.LLMChain', 'langchain'],
  ['a.ex', 'ReqLLM.generate_text!(model, "Hi")', 'req_llm'],
  ['a.ex', 'client = Anthropix.init(key)', 'anthropix'],
];

const languageOf = (file: string) =>
  LANGUAGES.find((l) => l.extensions.includes(path.extname(file)))?.id;

describe('a package that has no rules', () => {
  it.each(NO_RULES)('is named: %s %s', (file, line, name) => {
    expect(detectUnparsed({ file, text: `${line}\n` })).toEqual({
      touchpoints: [],
      unmatched: [name],
    });
  });

  it('has a line here for every package in the table', () => {
    const tested = NO_RULES.map(
      ([file, , name]) => `${languageOf(file)} ${name}`
    );
    const listed = AI_RULES.filter((r) => !r.calls.length).map(
      (r) => `${r.language} ${r.package}`
    );
    expect([...new Set(tested)].sort()).toEqual([...new Set(listed)].sort());
  });

  it.each([
    ['search for Django', 'a.py', 'from haystack import indexes'],
    ['search for Django', 'a.py', 'from haystack.query import SearchQuerySet'],
    ['agents of the project', 'a.py', 'from agents import Researcher'],
    ['a word of the project', 'a.py', 'from together import both'],
    ['a teacher', 'a.py', 'from instructor import Instructor'],
    ['a client that has rules', 'a.py', 'c = instructor.from_openai(OpenAI())'],
    ['a download', 'a.py', 'from huggingface_hub import snapshot_download'],
    ['another AWS service', 'a.py', 'c = boto3.client("s3")'],
    ['a comment', 'a.py', '# from pydantic_ai import Agent'],
    ['a rig of the project', 'a.rs', 'use rig::Motor;'],
    ['a module of the project', 'a.ex', 'alias Shop.LangChain.Chain'],
    ['a longer name', 'A.java', 'import org.springframework.aid.X;'],
    ['a longer name', 'A.cs', 'using Microsoft.Extensions.AIO;'],
  ])('is not named for %s: %s %s', (_label, file, line) => {
    expect(detectUnparsed({ file, text: `${line}\n` }).unmatched).toEqual([]);
  });

  it('is not named beside a package of its family that has rules', () => {
    const file = 'A.java';
    const text = `import dev.langchain4j.service.AiServices;
import dev.langchain4j.model.ollama.OllamaChatModel;
class A { String s = model.CALL("hi"); }`;
    const named = (call: string) =>
      detectUnparsed({ file, text: text.replace('CALL', call) }).unmatched;
    expect(named('chat')).toEqual([]);
    expect(named('ask')).toEqual(['dev.langchain4j:langchain4j-ollama']);
  });

  it('is named beside the call of another package', () => {
    const text = `from openai import OpenAI
from pydantic_ai import Agent
OpenAI().responses.create(input="hi")
`;
    const { touchpoints, unmatched } = detectUnparsed({ file: 'a.py', text });
    expect(touchpoints).toHaveLength(1);
    expect(unmatched).toEqual(['pydantic-ai']);
  });
});

describe('the rule table', () => {
  it('has rules for exactly the languages read by rules', () => {
    const withRules = new Set(AI_RULES.map((r) => r.language));
    expect(
      LANGUAGES.filter((l) => l.coverage === 'rules').map((l) => l.id)
    ).toEqual(LANGUAGES.map((l) => l.id).filter((id) => withRules.has(id)));
  });
});

/** Each case is a row of the report's detector-limits table. */
describe('known limits', () => {
  it.each([
    [
      'a call without parentheses',
      'a.rb',
      'require "openai"\nclient.chat parameters: p\n',
    ],
    [
      'a call of Elixir without parentheses',
      'a.ex',
      'OpenAI.chat_completion model: m\n',
    ],
    [
      'code inside an interpolated string',
      'a.py',
      'import ollama\nx = f"{ollama.chat(m)}"\n',
    ],
    ['a host built from parts', 'a.py', 'url = "https://" + "api." + domain\n'],
    [
      'only a key name and a model id',
      'a.py',
      'run(os.environ["OPENAI_API_KEY"], "gpt-6.2-sol")\n',
    ],
  ])('misses %s', (_label, file, text) => {
    expect(found(file, text)).toEqual([]);
  });

  it.each([
    [
      'a host in a setting',
      'a.py',
      'URL = "https://api.openai.com/v1"\n',
      'endpoint openai/cloud 1',
    ],
    [
      'a host in a heredoc',
      'a.sh',
      'cat <<E\nsee https://api.openai.com/v1/responses\nE\n',
      'endpoint openai/cloud 2',
    ],
    [
      'the same method on another object',
      'A.cs',
      'using OllamaSharp;\nawait http.SendAsync(request);\n',
      'SendAsync ollama/local 2',
    ],
    [
      'a module of the project that another file defines',
      'a.ex',
      'defmodule Shop do\n  def go, do: OpenAI.embeddings(1)\nend\n',
      'OpenAI.embeddings openai/cloud 2',
    ],
    [
      'a test inside a source file',
      'a.rs',
      'use ollama_rs::Ollama;\n#[cfg(test)]\nmod t { fn a() { o.generate(r); } }\n',
      'generate ollama/local 3',
    ],
  ])('takes %s for a call', (_label, file, text, expected) => {
    expect(found(file, text)).toEqual([expected]);
  });
});
