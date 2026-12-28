/**
 * The AI SDKs eval-harness knows in the languages it does not parse: data, not
 * code paths. A rule applies to a file only when one of its `imports` matches.
 * Every package was checked against its registry, and every call form against
 * the SDK's own README or source, on 2026-12-24; the community SDKs of Kotlin,
 * Swift, Dart and Elixir on 2026-12-26.
 *
 * A call form is literal text; spaces and line breaks may sit between its
 * parts, and `*` stands for the rest of a name (`.create*(`). A form that
 * starts with a name is the whole of it: `Shop.OpenAI.x(` is not `OpenAI.x(`.
 */
type Provider = 'anthropic' | 'google' | 'openai' | 'ollama' | 'unknown';

export interface AiRule {
  /** A language id of the stack table. */
  language: string;
  /** The package name in its registry. */
  package: string;
  /** What a manifest calls it, when that is not `package`. */
  listedAs?: string;
  provider: Provider;
  locality: 'cloud' | 'local' | 'unknown';
  /** Matched against the source with comments blanked and strings kept. */
  imports: RegExp;
  calls: readonly string[];
  /** Functions called by bare name after `from <package> import <name>`. */
  named?: readonly string[];
}

const cloud = 'cloud' as const;
const local = 'local' as const;
const unknown = 'unknown' as const;

const python = (module: string) =>
  new RegExp(
    `^[ \\t]*(?:from[ \\t]+|import[ \\t]+(?:[^\\n#]*,[ \\t]*)?)${module}\\b`,
    'm'
  );
/** `from <module> import … <name>`, for a module whose name says too little. */
const pythonName = (module: string, name: string) =>
  new RegExp(
    `^[ \\t]*from[ \\t]+${module}[ \\t]+import[ \\t]+(?:\\([^)]{0,2000}|[^\\n(]*)\\b(?:${name})\\b`,
    'm'
  );
/** `module` is a pattern: write its dots escaped. */
const go = (module: string) =>
  new RegExp(`"${module}(?:/v\\d+)?(?:/[^"\\n]*)?"`);
const jvm = (pkg: string) =>
  new RegExp(
    `^[ \\t]*import[ \\t]+(?:static[ \\t]+)?${pkg.replaceAll('.', '\\.')}\\.`,
    'm'
  );
const dotnet = (ns: string) =>
  new RegExp(
    `^[ \\t]*(?:global[ \\t]+)?using[ \\t]+(?:\\w+[ \\t]*=[ \\t]*)?${ns.replaceAll('.', '\\.')}\\b`,
    'm'
  );
/** `require`, or the client's class (Rails loads gems by itself). */
const ruby = (gem: string, module: string) =>
  new RegExp(
    `^[ \\t]*require[ \\t(]+["']${gem}["']|\\b${module}::Client\\b`,
    'm'
  );
const rust = (crate: string) =>
  new RegExp(`^[ \\t]*(?:pub[ \\t]+)?use[ \\t]+${crate}\\b`, 'm');
const php = (namespace: string) =>
  new RegExp(
    `^[ \\t]*use[ \\t]+${namespace.replaceAll('\\', '\\\\')}\\\\`,
    'm'
  );
const swift = (module: string) =>
  new RegExp(
    `^[ \\t]*(?:@\\w+[ \\t]+)?import[ \\t]+(?:(?:struct|class|enum|protocol)[ \\t]+)?${module}\\b`,
    'm'
  );
const dart = (pkg: string) =>
  new RegExp(`^[ \\t]*import[ \\t]+["']package:${pkg}/`, 'm');

/** The module of the package, which needs no import. A project may have one of
 * its own with that name, or give it to another one. */
const ELIXIR_OPENAI =
  /^(?![\s\S]*?(?:\balias[ \t]+[\w.]+\.(?:OpenAI\b|\{[^}]{0,500}\bOpenAI\b)|\bas:[ \t]*OpenAI\b|\bdefmodule[ \t]+OpenAI\b))[\s\S]*?(?<![\w.])OpenAI\.[a-z]/;
const OPENAI_EX = ['Chat.Completions', 'Responses', 'Embeddings'];
const creates = (module: string) => [`${module}.create(`, `${module}.create!(`];

const DOTNET_OPENAI = [
  '.CompleteChat*(',
  '.CreateResponse*(',
  '.GenerateEmbedding*(',
];

/** language, package, provider, locality, imports, calls, named. */
type Row = [
  string,
  string,
  Provider,
  AiRule['locality'],
  RegExp,
  readonly string[],
  (readonly string[])?,
];

// prettier-ignore
const ROWS: readonly Row[] = [
  ['python', 'openai', 'openai', cloud, python('openai'), ['.responses.create(', '.responses.parse(', '.responses.stream(', '.chat.completions.create(', '.chat.completions.parse(', '.chat.completions.stream(', '.embeddings.create(']],
  ['python', 'anthropic', 'anthropic', cloud, python('anthropic'), ['.messages.create(', '.messages.stream(', '.messages.tool_runner(']],
  ['python', 'google-genai', 'google', cloud, /^[ \t]*(?:from[ \t]+google[ \t]+import[^\n]*\bgenai\b|(?:import|from)[ \t]+google\.genai\b)/m, ['.interactions.create(', '.models.generate_content*(', '.models.embed_content(', '.send_message*(']],
  ['python', 'ollama', 'ollama', local, python('ollama'), ['.chat(', '.generate(', '.embed(', '.embeddings('], ['chat', 'generate', 'embed', 'embeddings']],
  ['python', 'litellm', unknown, unknown, python('litellm'), ['.completion(', '.acompletion('], ['completion', 'acompletion']],
  ['go', 'github.com/openai/openai-go', 'openai', cloud, go('github\\.com/openai/openai-go'), ['.Responses.New*(', '.Chat.Completions.New*(', '.Embeddings.New(']],
  ['go', 'github.com/sashabaranov/go-openai', 'openai', cloud, go('github\\.com/sashabaranov/go-openai'), ['.CreateChatCompletion*(', '.CreateResponse*(', '.CreateEmbeddings(']],
  ['go', 'github.com/anthropics/anthropic-sdk-go', 'anthropic', cloud, go('github\\.com/anthropics/anthropic-sdk-go'), ['.Messages.New*(']],
  ['go', 'google.golang.org/genai', 'google', cloud, go('google\\.golang\\.org/genai'), ['.Interactions.Create(', '.Models.GenerateContent*(', '.Models.EmbedContent(']],
  ['go', 'github.com/ollama/ollama', 'ollama', local, go('github\\.com/ollama/ollama/api'), ['.Chat(', '.Generate(', '.Embed(', '.Embeddings(']],
  ['jvm', 'com.openai:openai-java', 'openai', cloud, jvm('com.openai'), ['.responses().create*(', '.chat().completions().create*(', '.embeddings().create(']],
  ['jvm', 'com.anthropic:anthropic-java', 'anthropic', cloud, jvm('com.anthropic'), ['.messages().create*(']],
  ['jvm', 'com.google.genai:google-genai', 'google', cloud, jvm('com.google.genai'), ['.interactions.create(', '.models.generateContent*(', '.models.embedContent(']],
  ['jvm', 'dev.langchain4j:langchain4j-ollama', 'ollama', local, jvm('dev.langchain4j.model.ollama'), ['.chat(']],
  ['jvm', 'dev.langchain4j:langchain4j-open-ai', 'openai', cloud, jvm('dev.langchain4j.model.openai'), ['.chat(']],
  // `.response(` also fetches an answer that is there already, so it is left out.
  ['jvm', 'com.aallam.openai:openai-client', 'openai', cloud, jvm('com.aallam.openai'), ['.chatCompletion(', '.chatCompletions(', '.createChatCompletion(', '.streamChatCompletions(', '.createResponse(', '.streamResponses(', '.createEmbeddings(']],
  // Other clients have an `embeddings(` too, such as one for a vector store.
  ['jvm', 'com.aallam.openai:openai-client', 'openai', cloud, /^[ \t]*import[ \t]+com\.aallam\.openai\.(?:client|api\.embedding)\./m, ['.embeddings(']],
  ['dotnet', 'OpenAI', 'openai', cloud, dotnet('OpenAI'), DOTNET_OPENAI],
  ['dotnet', 'Azure.AI.OpenAI', 'openai', cloud, dotnet('Azure.AI.OpenAI'), DOTNET_OPENAI],
  ['dotnet', 'Anthropic', 'anthropic', cloud, dotnet('Anthropic'), ['.Messages.Create*(']],
  ['dotnet', 'Google.GenAI', 'google', cloud, dotnet('Google.GenAI'), ['.Interactions.Create*(', '.Models.GenerateContent*(', '.Models.EmbedContent*(']],
  ['dotnet', 'OllamaSharp', 'ollama', local, dotnet('OllamaSharp'), ['.GenerateAsync(', '.SendAsync(']],
  // Two gems share `require "openai"`: `openai` and `ruby-openai`.
  ['ruby', 'openai', 'openai', cloud, ruby('openai', 'OpenAI'), ['.responses.create(', '.responses.stream(', '.chat.completions.create(', '.embeddings.create(']],
  ['ruby', 'ruby-openai', 'openai', cloud, ruby('openai', 'OpenAI'), ['.chat(', '.completions(', '.embeddings(']],
  ['ruby', 'anthropic', 'anthropic', cloud, ruby('anthropic', 'Anthropic'), ['.messages.create(', '.messages.stream(', '.messages.tool_runner(']],
  ['php', 'openai-php/client', 'openai', cloud, /^[ \t]*use[ \t]+OpenAI\b(?!\\Laravel)|\bOpenAI::(?:client|factory)\b/m, ['->responses()->create*(', '->chat()->create*(', '->embeddings()->create(']],
  ['php', 'openai-php/laravel', 'openai', cloud, /^[ \t]*use[ \t]+OpenAI\\Laravel\b/m, ['OpenAI::responses()->create*(', 'OpenAI::chat()->create*(', 'OpenAI::embeddings()->create(']],
  ['php', 'anthropic-ai/sdk', 'anthropic', cloud, php('Anthropic'), ['->messages->create*(']],
  ['rust', 'async-openai', 'openai', cloud, rust('async_openai'), ['.responses().create*(', '.chat().create*(', '.embeddings().create*(']],
  ['swift', 'github.com/MacPaw/OpenAI', 'openai', cloud, swift('OpenAI'), ['.chats(', '.chatsStream(', '.responses.createResponse*(', '.embeddings(']],
  ['dart', 'dart_openai', 'openai', cloud, dart('dart_openai'), ['.chat.create*(', '.responses.create*(', '.embedding.create(']],
  ['elixir', 'openai', 'openai', cloud, ELIXIR_OPENAI, ['OpenAI.chat_completion(', 'OpenAI.completions(', 'OpenAI.embeddings(']],
  ['elixir', 'openai_ex', 'openai', cloud, /(?<![\w."])OpenaiEx\b/, OPENAI_EX.flatMap((name) => creates(`OpenaiEx.${name}`))],
  // The short name only after its own alias: a project has a `Responses` too.
  ...OPENAI_EX.map((name): Row => ['elixir', 'openai_ex', 'openai', cloud, new RegExp(`^[ \\t]*alias[ \\t]+OpenaiEx\\.(?:\\{[^}]{0,500}\\b)?${name.split('.')[0]}\\b`, 'm'), creates(name)]),
  ['rust', 'ollama-rs', 'ollama', local, rust('ollama_rs'), ['.generate*(', '.send_chat_messages*(']],
];

/** language, package, imports: common AI packages whose calls no rule reads. A
 * file that imports one is named in the report and proves nothing else, so a
 * name that may as well be something else is not here. Each form was checked on
 * 2026-12-27 against the package's documentation or its published files. */
// prettier-ignore
const UNREAD: readonly (readonly [string, string, RegExp])[] = [
  ['python', 'google-generativeai', python('google\\.generativeai')],
  ['python', 'langchain', python('langchain\\w*')],
  ['python', 'langgraph', python('langgraph')],
  ['python', 'llama-index', python('llama_index')],
  ['python', 'pydantic-ai', python('pydantic_ai')],
  ['python', 'semantic-kernel', python('semantic_kernel')],
  ['python', 'agent-framework', python('agent_framework')],
  ['python', 'crewai', python('crewai')],
  // `haystack` is also a search package for Django.
  ['python', 'haystack-ai', python('haystack\\.(?:components|dataclasses|document_stores|tools)')],
  ['python', 'haystack-ai', pythonName('haystack', 'Pipeline|AsyncPipeline|Document|component')],
  ['python', 'dspy', python('dspy')],
  ['python', 'autogen', python('autogen_(?:agentchat|core|ext)')],
  ['python', 'agno', python('agno')],
  ['python', 'smolagents', python('smolagents')],
  // `from_openai(…)` wraps a client that has rules.
  ['python', 'instructor', /(?<![\w.])instructor\.from_provider\(/],
  ['python', 'openai-agents', pythonName('agents', 'Runner')],
  ['python', 'claude-agent-sdk', python('claude_agent_sdk')],
  ['python', 'google-adk', python('google\\.adk')],
  ['python', 'google-cloud-aiplatform', python('vertexai')],
  ['python', 'strands-agents', pythonName('strands', 'Agent')],
  ['python', 'mistralai', python('mistralai')],
  ['python', 'cohere', python('cohere')],
  ['python', 'groq', python('groq')],
  ['python', 'together', pythonName('together', '(?:Async)?Together')],
  ['python', 'xai-sdk', python('xai_sdk')],
  ['python', 'azure-ai-inference', python('azure\\.ai\\.inference')],
  ['python', 'huggingface_hub', pythonName('huggingface_hub', '(?:Async)?InferenceClient')],
  ['python', 'llama-cpp-python', python('llama_cpp')],
  ['python', 'boto3 bedrock-runtime', /\bclient\(\s*(?:service_name\s*=\s*)?["']bedrock-runtime["']/],
  ['go', 'github.com/tmc/langchaingo', go('github\\.com/tmc/langchaingo')],
  ['go', 'github.com/firebase/genkit/go', go('github\\.com/firebase/genkit/go')],
  ['go', 'github.com/cloudwego/eino', go('github\\.com/cloudwego/eino(?:-ext)?')],
  ['go', 'google.golang.org/adk', go('google\\.golang\\.org/adk')],
  ['go', 'github.com/google/generative-ai-go', go('github\\.com/google/generative-ai-go')],
  ['go', 'cloud.google.com/go/vertexai/genai', go('cloud\\.google\\.com/go/vertexai/genai')],
  ['go', 'github.com/cohere-ai/cohere-go', go('github\\.com/cohere-ai/cohere-go')],
  ['go', 'github.com/aws/aws-sdk-go-v2/service/bedrockruntime', go('github\\.com/aws/aws-sdk-go-v2/service/bedrockruntime')],
  ...['org.springframework.ai', 'dev.langchain4j', 'io.quarkiverse.langchain4j', 'com.microsoft.semantickernel', 'ai.koog', 'com.google.adk', 'com.embabel.agent', 'com.azure.ai.openai', 'com.google.cloud.vertexai', 'io.github.ollama4j', 'software.amazon.awssdk.services.bedrockruntime'].map((pkg) => ['jvm', pkg, jvm(pkg)] as const),
  ...['Microsoft.Extensions.AI', 'Microsoft.SemanticKernel', 'Microsoft.Agents.AI', 'Amazon.BedrockRuntime'].map((ns) => ['dotnet', ns, dotnet(ns)] as const),
  ['dotnet', 'LLamaSharp', dotnet('LLama')],
  ['ruby', 'ruby_llm', /^[ \t]*require[ \t(]+["']ruby_llm["']|(?<![\w:])RubyLLM[.:]/m],
  ['ruby', 'langchainrb', /^[ \t]*require[ \t(]+["']langchain["']|(?<![\w:])Langchain::(?:LLM|Assistant)\b/m],
  ['ruby', 'aws-sdk-bedrockruntime', /\bAws::BedrockRuntime\b/],
  ['php', 'prism-php/prism', php('Prism\\Prism')],
  ['php', 'theodo-group/llphant', php('LLPhant')],
  ['php', 'neuron-core/neuron-ai', php('NeuronAI')],
  ['php', 'laravel/ai', php('Laravel\\Ai')],
  ['php', 'symfony/ai', php('Symfony\\AI')],
  ['php', 'google-gemini-php/client', /(?<![\w\\])Gemini::(?:client|factory)\(/],
  ['php', 'aws/aws-sdk-php BedrockRuntime', php('Aws\\BedrockRuntime')],
  ['rust', 'rig', /^[ \t]*(?:pub[ \t]+)?use[ \t]+rig(?:_core)?::(?:\{[^}]{0,500}\b)?(?:agent|client|completion|embeddings|extractor|message|pipeline|prelude|providers|streaming|tool|vector_store)\b/m],
  ['rust', 'genai', rust('genai')],
  ['rust', 'langchain-rust', rust('langchain_rust')],
  ['rust', 'mistralrs', rust('mistralrs')],
  ['rust', 'aws-sdk-bedrockruntime', rust('aws_sdk_bedrockruntime')],
  ...['FoundationModels', 'FirebaseAILogic', 'SwiftOpenAI', 'SwiftAnthropic', 'MLXLLM', 'AnyLanguageModel'].map((module) => ['swift', module, swift(module)] as const),
  ['dart', 'langchain', dart('langchain\\w*')],
  ...['firebase_ai', 'google_generative_ai', 'googleai_dart', 'openai_dart', 'anthropic_sdk_dart', 'ollama_dart'].map((pkg) => ['dart', pkg, dart(pkg)] as const),
  ['elixir', 'langchain', /(?<![\w.])LangChain\.[A-Z]/],
  ['elixir', 'req_llm', /(?<![\w.])ReqLLM\.\w/],
  ['elixir', 'anthropix', /(?<![\w.])Anthropix\.\w/],
];

/** Packages above that go by what code imports → their name in a manifest. */
const LISTED_AS: Readonly<Record<string, string>> = {
  'com.azure.ai.openai': 'com.azure:azure-ai-openai',
  'com.google.cloud.vertexai': 'com.google.cloud:google-cloud-vertexai',
  'com.microsoft.semantickernel': 'com.microsoft.semantic-kernel',
  'software.amazon.awssdk.services.bedrockruntime':
    'software.amazon.awssdk:bedrockruntime',
  'Amazon.BedrockRuntime': 'AWSSDK.BedrockRuntime',
};

export const AI_RULES: readonly AiRule[] = [
  ...ROWS,
  ...UNREAD.map(([language, pkg, imports]): Row => [
    language,
    pkg,
    unknown,
    unknown,
    imports,
    [],
  ]),
].map(([language, pkg, provider, locality, imports, calls, named]) => ({
  language,
  package: pkg,
  listedAs: LISTED_AS[pkg],
  provider,
  locality,
  imports,
  calls,
  named,
}));

/** Calls of one kind and where their options sit (dotted paths). */
export interface SdkCallForms {
  /** Member chains after the client. */
  calls: readonly string[];
  embedding?: true;
  /** Options that give the output a shape. */
  output?: readonly string[];
  tools?: string;
  cap?: readonly string[];
  /** Options that hold what is sent to the model. */
  input: readonly string[];
  contextSize?: string;
  /** The call is made on what this call returned, which holds the model. */
  session?: string;
}

/** An SDK called directly from TypeScript or JavaScript, matched on the syntax
 * tree. Checked on 2026-12-24 against the published type files of `openai`
 * 7.82.1, `@anthropic-ai/sdk` 1.25.0, `@google/genai` 3.12.0 and `ollama`
 * 0.6.4. */
export interface ParsedSdk {
  package: string;
  /** Specifiers its client comes from. */
  entries: readonly string[];
  provider: Exclude<Provider, 'unknown'>;
  locality: 'cloud' | 'local';
  /** Exported client classes. */
  clients: readonly string[];
  /** The default export is a client, not a class. */
  defaultIsClient?: true;
  /** Client options that set its address. */
  address: readonly string[];
  forms: readonly SdkCallForms[];
  /** Other calls that reach a model: named in the report, not read. */
  others?: readonly string[];
}

const ANTHROPIC_MESSAGES = {
  output: ['output_config.format', 'output_format'],
  tools: 'tools',
  cap: ['max_tokens'],
  input: ['messages', 'system'],
};
const GOOGLE_CONFIG = {
  output: ['config.responseSchema', 'config.responseJsonSchema'],
  tools: 'config.tools',
  cap: ['config.maxOutputTokens'],
};
const OLLAMA_OPTIONS = {
  output: ['format'],
  cap: ['options.num_predict'],
  contextSize: 'options.num_ctx',
};

export const PARSED_SDKS: readonly ParsedSdk[] = [
  {
    package: 'openai',
    entries: ['openai'],
    provider: 'openai',
    locality: 'cloud',
    clients: ['default', 'OpenAI', 'AzureOpenAI'],
    address: ['baseURL', 'endpoint'],
    forms: [
      {
        calls: ['responses.create', 'responses.parse', 'responses.stream'],
        output: ['text.format'],
        tools: 'tools',
        cap: ['max_output_tokens'],
        input: ['input', 'instructions'],
      },
      {
        calls: [
          'chat.completions.create',
          'chat.completions.parse',
          'chat.completions.stream',
          'chat.completions.runTools',
        ],
        output: ['response_format'],
        tools: 'tools',
        cap: ['max_completion_tokens', 'max_tokens'],
        input: ['messages'],
      },
      { calls: ['embeddings.create'], embedding: true, input: ['input'] },
    ],
    others: [
      'completions.create',
      'images.generate',
      'images.edit',
      'audio.speech.create',
      'audio.transcriptions.create',
      'audio.translations.create',
      'moderations.create',
      'batches.create',
      'beta.threads.runs.create',
      'beta.threads.runs.stream',
      'beta.threads.createAndRun',
    ],
  },
  {
    package: '@anthropic-ai/sdk',
    entries: ['@anthropic-ai/sdk'],
    provider: 'anthropic',
    locality: 'cloud',
    clients: ['default', 'Anthropic'],
    address: ['baseURL'],
    forms: [
      {
        ...ANTHROPIC_MESSAGES,
        calls: [
          'messages.create',
          'messages.parse',
          'messages.stream',
          'beta.messages.create',
          'beta.messages.parse',
          'beta.messages.stream',
          'beta.messages.toolRunner',
        ],
      },
    ],
    others: [
      'completions.create',
      'messages.batches.create',
      'beta.messages.batches.create',
    ],
  },
  {
    package: '@google/genai',
    entries: ['@google/genai', '@google/genai/node', '@google/genai/web'],
    provider: 'google',
    locality: 'cloud',
    clients: ['GoogleGenAI'],
    address: ['httpOptions.baseUrl'],
    forms: [
      {
        ...GOOGLE_CONFIG,
        calls: ['models.generateContent', 'models.generateContentStream'],
        input: ['contents', 'config.systemInstruction'],
      },
      { calls: ['models.embedContent'], embedding: true, input: ['contents'] },
      {
        calls: ['interactions.create'],
        output: ['response_format'],
        tools: 'tools',
        cap: ['generation_config.max_output_tokens'],
        input: ['input', 'system_instruction'],
      },
      {
        ...GOOGLE_CONFIG,
        calls: ['sendMessage', 'sendMessageStream'],
        input: ['message'],
        session: 'chats.create',
      },
    ],
    others: [
      'models.generateImages',
      'models.editImage',
      'models.generateVideos',
      'live.connect',
      'batches.create',
    ],
  },
  {
    package: 'ollama',
    entries: ['ollama', 'ollama/browser'],
    provider: 'ollama',
    locality: 'local',
    clients: ['Ollama'],
    defaultIsClient: true,
    address: ['host'],
    forms: [
      {
        ...OLLAMA_OPTIONS,
        calls: ['chat', 'generate'],
        tools: 'tools',
        input: ['messages', 'prompt', 'system'],
      },
      {
        calls: ['embed', 'embeddings'],
        embedding: true,
        input: ['input', 'prompt'],
        contextSize: 'options.num_ctx',
      },
    ],
  },
];

/** The same as `UNREAD` for TypeScript and JavaScript: common AI packages, by
 * name or, with a `/` at the end, by scope. Each was looked up in the npm
 * registry on 2026-12-27. Providers for `ai` (`@ai-sdk/*`) are not here: the
 * calls that use them are found. */
// prettier-ignore
export const UNREAD_PACKAGES: readonly string[] = [
  'langchain', '@langchain/', '@mastra/', 'llamaindex', '@llamaindex/', 'genkit', '@genkit-ai/',
  '@openai/agents', '@openai/agents-core', '@openai/agents-openai', '@openai/agents-realtime', '@openai/codex-sdk',
  '@anthropic-ai/claude-agent-sdk', '@anthropic-ai/claude-code', '@anthropic-ai/bedrock-sdk', '@anthropic-ai/vertex-sdk', '@anthropic-ai/foundry-sdk', '@anthropic-ai/aws-sdk',
  '@google/generative-ai', '@google-cloud/vertexai', '@google/adk',
  '@aws-sdk/client-bedrock-runtime', '@aws-sdk/client-bedrock-agent-runtime',
  '@azure/openai', '@azure-rest/ai-inference', '@github/copilot-sdk', '@microsoft/copilot-sdk', '@cursor/sdk', '@opencode-ai/sdk',
  '@mistralai/mistralai', 'cohere-ai', 'groq-sdk', 'together-ai', 'replicate', '@huggingface/inference', '@cerebras/cerebras_cloud_sdk', '@perplexity-ai/perplexity_ai', '@openrouter/sdk', '@openrouter/agent', 'portkey-ai',
  '@lmstudio/sdk', 'node-llama-cpp', '@mlc-ai/web-llm',
  '@strands-agents/sdk', '@voltagent/core', '@inngest/agent-kit', '@copilotkit/runtime', '@browserbasehq/stagehand', 'beeai-framework', '@tanstack/ai', '@instructor-ai/instructor', '@ax-llm/ax', '@boundaryml/baml',
];
