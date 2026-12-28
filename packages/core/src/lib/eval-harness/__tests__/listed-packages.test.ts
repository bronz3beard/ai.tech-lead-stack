import { renderReport } from '../report';
import { type Files, graphOf } from './fixtures/graph-of';

/** The files whose use of AI is not checked, and the first lines of the report. */
async function scan(files: Files) {
  const graph = await graphOf(files);
  const lines = renderReport({ graph, kinds: new Map() }).split('\n');
  return {
    unreadAi: graph.unreadAi,
    limits: graph.couldNotSee.filter((line) => line.includes('lists')),
    top: lines.slice(2, lines.indexOf('## Stack')).join('\n'),
  };
}
const listed = (file: string, ...names: string[]) => ({
  file,
  names,
  isListed: true,
});

const PHP = `<?php
class Tagger {
  public function __construct(private $client) {}
  public function tags(string $post) {
    return $this->client->responses()->create(['model' => 'gpt-4.1-mini', 'input' => $post]);
  }
}
`;
const COMPOSER = '{ "require": { "openai-php/client": "*" } }';
const PYTHON = 'def ask(client, q):\n    return client.run(q)\n';

describe('an AI package that a manifest lists and no code is known to use', () => {
  it('is named at the top of the report, with the manifest', async () => {
    const { unreadAi, limits, top } = await scan({
      'composer.json': COMPOSER,
      'src/Tagger.php': PHP,
    });
    expect(unreadAi).toEqual([listed('composer.json', 'openai-php/client')]);
    expect(limits).toEqual([
      'composer.json: lists openai-php/client, but no known use of it was found (tests are not counted)',
    ]);
    expect(top.split('\n')[0]).toBe(
      'No place that uses AI was found, but 1 manifest lists an AI package with no known use: `composer.json` (`openai-php/client`). A call that uses it was not checked. See [What I could not see](#what-i-could-not-see).'
    );
    expect(top).toContain(
      '\nNothing was checked, so a missing eval or harness check around what this manifest lists would not show here.'
    );
    expect(top).not.toContain('No gap was found.');
  });

  it('is named beside the files that use AI in a way no rule reads', async () => {
    const { top } = await scan({
      'composer.json': COMPOSER,
      'src/Tagger.php': PHP,
      'requirements.txt': 'groq\nlangchain-openai\nopenai\nanthropic\n',
      'app/ask.py': 'from langchain_openai import ChatOpenAI\n',
    });
    expect(top).toContain(
      '1 file uses AI in a way this script cannot read: `app/ask.py` (`langchain`). '
    );
    expect(top.split('\n')[0]).toMatch(
      /No other place that uses AI was found\. 2 manifests list AI packages with no known use: `composer\.json` \(`openai-php\/client`\), `requirements\.txt` \(`anthropic`, `groq`, `openai`\)\.$/
    );
    expect(top).toContain('harness check in this file would not show here.');
  });

  it('is named beside the places that were found', async () => {
    const { top } = await scan({
      'composer.json': COMPOSER,
      'src/Tagger.php': PHP,
      'app/ask.py':
        'from openai import OpenAI\nclient = OpenAI()\ndef ask(q):\n    return client.responses.create(model="gpt-4o", input=q)\n',
      'requirements.txt': 'openai\n',
    });
    expect(top.split('\n')[1]).toBe(
      '1 manifest lists an AI package with [no known use](#what-i-could-not-see): `composer.json` (`openai-php/client`).'
    );
  });

  it.each<[string, string, string[]]>([
    [
      'requirements.txt',
      '# groq\n-r base.txt\nOpenAI[realtime]>=2 # client\nllama_index.core\n',
      ['llama-index', 'openai'],
    ],
    [
      'pyproject.toml',
      '[project]\nname = "app"\nkeywords = ["groq"]\ndependencies = [\n  "openai>=2",\n  # "cohere",\n]\n[project.optional-dependencies]\nai = ["anthropic"]\n',
      ['anthropic', 'openai'],
    ],
    [
      'pyproject.toml',
      '[tool.poetry]\nname = "groq"\n[tool.poetry.dependencies]\npython = "^3.12"\nopenai = "^2"\nlangchain = { version = "1", extras = ["cohere"] }\n[tool.poetry.group.dev.dependencies.dspy]\nversion = "3"\n',
      ['dspy', 'langchain', 'openai'],
    ],
    ['Pipfile', '[packages]\nopenai = "*"\n', ['openai']],
    [
      'setup.py',
      'from setuptools import setup\nsetup(name="groq", install_requires=["openai>=2"], keywords=["cohere"])\n',
      ['openai'],
    ],
    [
      'setup.cfg',
      '[metadata]\nname = groq\n[options]\ninstall_requires =\n    openai>=2\n    requests\n',
      ['openai'],
    ],
    [
      'go.mod',
      'module github.com/acme/app\n\nrequire github.com/sashabaranov/go-openai v1.41.2\nrequire (\n\tgithub.com/openai/openai-go/v3 v3.2.0\n\tgithub.com/anthropics/anthropic-sdk-go v1.2.0 // indirect\n)\n',
      ['github.com/openai/openai-go', 'github.com/sashabaranov/go-openai'],
    ],
    [
      'Cargo.toml',
      '[package]\nname = "app"\nkeywords = ["genai"]\n[dependencies]\nllm = { package = "async-openai", version = "0.30" }\nrig-core = "0.20"\n[dependencies.ollama-rs]\nversion = "0.3"\n',
      ['async-openai', 'ollama-rs', 'rig'],
    ],
    [
      'pom.xml',
      '<project><dependencies>\n<!-- <dependency><groupId>com.openai</groupId><artifactId>openai-java</artifactId></dependency> -->\n<dependency>\n<groupId>com.anthropic</groupId>\n<artifactId>anthropic-java</artifactId>\n</dependency>\n<dependency><groupId>org.springframework.ai</groupId><artifactId>spring-ai-starter-model-openai</artifactId></dependency>\n<dependency><groupId>software.amazon.awssdk</groupId><artifactId>bedrockruntime</artifactId></dependency>\n</dependencies></project>\n',
      [
        'com.anthropic:anthropic-java',
        'org.springframework.ai',
        'software.amazon.awssdk.services.bedrockruntime',
      ],
    ],
    [
      'build.gradle.kts',
      'dependencies {\n  // implementation("com.openai:openai-java:4.0.0")\n  implementation("dev.langchain4j:langchain4j-open-ai:1.4.0")\n  implementation("dev.langchain4j:langchain4j:1.4.0")\n}\n',
      ['dev.langchain4j:langchain4j-open-ai'],
    ],
    [
      'App/App.csproj',
      '<Project>\n<ItemGroup>\n<PackageReference Include="OpenAI" Version="2.5.0" />\n<PackageReference Include="Microsoft.Extensions.AI.OpenAI" Version="10.0.0" />\n<PackageReference Include="OpenAI.Fake" Version="1.0.0" />\n</ItemGroup>\n</Project>\n',
      ['Microsoft.Extensions.AI', 'OpenAI'],
    ],
    [
      'Gemfile',
      "source 'https://rubygems.org'\n# gem 'anthropic'\ngem 'ruby-openai', '~> 8'\n",
      ['ruby-openai'],
    ],
    [
      'composer.json',
      '{ "name": "groq/app", "suggest": { "laravel/ai": "for chat" }, "require": { "php": "^8.4" }, "require-dev": { "anthropic-ai/sdk": "*" } }',
      ['anthropic-ai/sdk'],
    ],
    [
      'Package.swift',
      'let package = Package(name: "App", dependencies: [\n  .package(url: "https://github.com/MacPaw/OpenAI.git", from: "0.4.0"),\n  .package(url: "https://github.com/jamesrochabrun/SwiftAnthropic", from: "2.0.0"),\n])\n',
      ['SwiftAnthropic', 'github.com/MacPaw/OpenAI'],
    ],
    [
      'pubspec.yaml',
      'name: openai_dart\ndependencies:\n  flutter:\n    sdk: flutter\n  dart_openai: ^6.0.0\n',
      ['dart_openai'],
    ],
    [
      'mix.exs',
      'defmodule App.MixProject do\n  defp deps, do: [{:anthropix, "~> 0.6"}, {:jason, "~> 1.4"}]\nend\n',
      ['anthropix'],
    ],
    [
      'package.json',
      '{ "name": "app", "keywords": ["langchain"], "dependencies": { "openai": "7", "@langchain/core": "1", "react": "20" }, "devDependencies": { "ai": "7" } }',
      ['@langchain/core', 'ai', 'openai'],
    ],
    [
      'deno.json',
      '{ "imports": { "llm": "npm:openai@7", "@std/fs": "jsr:@std/fs@1" } }',
      ['openai'],
    ],
  ])('is read from %s: %#', async (file, text, names) => {
    const { unreadAi } = await scan({ [file]: text, 'app/ask.py': PYTHON });
    expect(unreadAi).toEqual([listed(file, ...names)]);
  });

  it.each<[string, Files]>([
    [
      'a file is a place that uses it',
      {
        'composer.json': COMPOSER,
        'src/ask.php':
          "<?php\n$client = OpenAI::client('k');\n$client->responses()->create(['model' => 'gpt-4o', 'input' => $q]);\n",
      },
    ],
    [
      'a file imports it and is named for that',
      {
        'requirements.txt': 'langchain-core\nlanggraph\n',
        'app/ask.py':
          'from langchain_core import prompts\nfrom langgraph.graph import StateGraph\n',
      },
    ],
    [
      'Python code uses it in a way that needs no rule',
      {
        'requirements.txt': 'huggingface_hub\n',
        'app/get.py': 'from huggingface_hub import hf_hub_download\n',
      },
    ],
    [
      'code uses another package of the same family',
      {
        'package.json':
          '{ "dependencies": { "langchain": "1", "@langchain/core": "1", "@langchain/openai": "1" } }',
        'src/ask.ts':
          "import { ChatOpenAI } from '@langchain/openai';\nnew ChatOpenAI();\n",
      },
    ],
    [
      'the general rule of its group reads the use',
      {
        'pom.xml':
          '<dependency><groupId>dev.langchain4j</groupId><artifactId>langchain4j-open-ai</artifactId></dependency>',
        'src/Ask.java': 'import dev.langchain4j.service.AiServices;\n',
      },
    ],
    [
      'the package is in this repository',
      {
        'package.json': '{ "dependencies": { "ai": "workspace:*" } }',
        'packages/ai/package.json': '{ "name": "ai" }',
        'src/ask.ts': 'export const n = 1;\n',
      },
    ],
    [
      'only a transitive or an unknown package is listed',
      {
        'go.mod':
          'module app\n\nrequire (\n\tgithub.com/openai/openai-go/v3 v3.2.0 // indirect\n)\n',
        'requirements.txt': 'openapi\nopenai-whisper\n',
        'app/ask.py': PYTHON,
      },
    ],
  ])('is not named when %s', async (_, files) => {
    const { unreadAi, limits } = await scan(files);
    expect(unreadAi.filter((u) => 'isListed' in u)).toEqual([]);
    expect(limits).toEqual([]);
  });

  it('is named when only a test uses it', async () => {
    const { unreadAi } = await scan({
      'composer.json': COMPOSER,
      'src/Tagger.php': PHP,
      'tests/TaggerTest.php':
        '<?php\nuse OpenAI\\Testing\\ClientFake;\n$fake = new ClientFake([]);\n',
    });
    expect(unreadAi).toEqual([listed('composer.json', 'openai-php/client')]);
  });
});

it('names an Elixir file that calls Anthropic through `anthropix`', async () => {
  const { unreadAi } = await scan({
    'mix.exs':
      'defmodule App.MixProject do\n  defp deps, do: [{:anthropix, "~> 0.6"}]\nend\n',
    'lib/app/oracle.ex':
      'defmodule App.Oracle do\n  def ask(q) do\n    client = Anthropix.init("k")\n    Anthropix.chat(client, model: "claude-sonnet-4-5", messages: q)\n  end\nend\n',
  });
  expect(unreadAi).toEqual([
    { file: 'lib/app/oracle.ex', names: ['anthropix'] },
  ]);
});
