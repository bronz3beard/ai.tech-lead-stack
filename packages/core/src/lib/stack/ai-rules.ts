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
  ['python', 'google-generativeai', 'google', cloud, python('google\\.generativeai'), []],
  ['python', 'langchain', unknown, unknown, python('langchain\\w*'), []],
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
  ['php', 'anthropic-ai/sdk', 'anthropic', cloud, /^[ \t]*use[ \t]+Anthropic\\/m, ['->messages->create*(']],
  ['rust', 'async-openai', 'openai', cloud, rust('async_openai'), ['.responses().create*(', '.chat().create*(', '.embeddings().create*(']],
  ['swift', 'github.com/MacPaw/OpenAI', 'openai', cloud, /^[ \t]*(?:@\w+[ \t]+)?import[ \t]+(?:(?:struct|class|enum|protocol)[ \t]+)?OpenAI\b/m, ['.chats(', '.chatsStream(', '.responses.createResponse*(', '.embeddings(']],
  ['dart', 'dart_openai', 'openai', cloud, /^[ \t]*import[ \t]+["']package:dart_openai\//m, ['.chat.create*(', '.responses.create*(', '.embedding.create(']],
  ['elixir', 'openai', 'openai', cloud, ELIXIR_OPENAI, ['OpenAI.chat_completion(', 'OpenAI.completions(', 'OpenAI.embeddings(']],
  ['elixir', 'openai_ex', 'openai', cloud, /(?<![\w."])OpenaiEx\b/, OPENAI_EX.flatMap((name) => creates(`OpenaiEx.${name}`))],
  // The short name only after its own alias: a project has a `Responses` too.
  ...OPENAI_EX.map((name): Row => ['elixir', 'openai_ex', 'openai', cloud, new RegExp(`^[ \\t]*alias[ \\t]+OpenaiEx\\.(?:\\{[^}]{0,500}\\b)?${name.split('.')[0]}\\b`, 'm'), creates(name)]),
  ['rust', 'ollama-rs', 'ollama', local, rust('ollama_rs'), ['.generate*(', '.send_chat_messages*(']],
];

export const AI_RULES: readonly AiRule[] = ROWS.map(
  ([language, pkg, provider, locality, imports, calls, named]) => ({
    language,
    package: pkg,
    provider,
    locality,
    imports,
    calls,
    named,
  })
);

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
