/**
 * The AI SDKs eval-harness knows in the languages it does not parse: data, not
 * code paths. A rule applies to a file only when one of its `imports` matches.
 * Every package was checked against its registry, and every call form against
 * the SDK's own README or source, on 2026-12-24.
 *
 * A call form is literal text; spaces and line breaks may sit between its
 * parts, and `*` stands for the rest of a name (`.create*(`).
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
