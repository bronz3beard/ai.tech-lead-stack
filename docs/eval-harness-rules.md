# eval-harness: the exact rules

This page is for a person who wants to know why the scan said what it said, or
who changes the scan. To use it you need only the [guide](eval-harness.md).

## Places that use AI

`walk.ts` lists every file under `--root` with the shared stack walk (sorted, no
symlinks, skipping the build and dependency folders of every ecosystem in the
table: `node_modules`, `.git`, `dist`, `build`, `.next`, `coverage`, `out`,
`.turbo`, `.venv`, `venv`, `__pycache__`, `target`, `vendor`, `.gradle`,
`.dart_tool`, `_build`, `Pods`, `obj`; and the toolbox's own work folders
`.dev-team`, `.loop-out`, `.reflexion-out`, `.tls`, `.tmp`, which hold copies of
the code). It discovers the stack from extensions and manifest names, then reads
code (`.ts .tsx .mts .cts .js .mjs .cjs`) and prompt files. Test files
(`__tests__/`, `*.test.*`, `*.spec.*`) and `package.json` files are kept apart
for the control joins; a file with tests and another name joins them when a pull
request may run it. TypeScript and JavaScript are read from their syntax tree;
there is no type checker. Other languages are read as [below](#languages).

| Class               | Found when                                                                                                                                                                                                                                                                                                                                                                                                             | Id                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `text-generation`   | `generateText` or `streamText` imported from `ai`, with no `tools`, `output` or `schema` key, or with `Output.text()`                                                                                                                                                                                                                                                                                                  |
| `structured-output` | `generateObject` or `streamObject`, or a call above with `output` or `schema`, and no `tools` key ([which outputs count as a schema](#output-schemas))                                                                                                                                                                                                                                                                 |
| `tool-use`          | a call above with a `tools` key (it wins over `output`/`schema`)                                                                                                                                                                                                                                                                                                                                                       | `<file>#<callee>:<n>`                     |
| `embedding`         | `embed` or `embedMany` from `ai`; or a plain `fetch(…)` call (not `window.fetch`) whose URL (a literal, or `process.env.X ?? '<literal>'`, also with `\|\|`, directly or through one `const`) has a host and contains `/api/embeddings` (`fetch('/api/embeddings')` asks the app's own server)                                                                                                                         | `<file>#<callee>:<n>`, `<file>#fetch:<n>` |
| `agent-cli`         | `codex`, `claude`, `gemini`, `agy` or `ollama` with `exec`, `-p`, `--print` or `run` among its words: an array literal (`['claude', '-p', q]`), a call with the name and an array (`spawn('claude', ['-p', q])`, the array also in a `const`), or a template after `$`. Not a list with nothing after the prompt flag, beside other commands, in a file that starts nothing (`[['ollama', 'run'], ['docker', 'run']]`) | `<file>#agent-cli:<cli>:<n>`              |
| `mcp-tool-surface`  | a `setRequestHandler(CallToolRequestSchema, …)` call                                                                                                                                                                                                                                                                                                                                                                   | `<file>#mcp-tools:1`                      |
| `prompt`            | a markdown file at `.ai/skills/*.md`, `.ai/*-skills/*.md`, `.claude/skills/*/SKILL.md` or `.claude/agents/*.md` whose leading `---` block is YAML with a string `name`                                                                                                                                                                                                                                                 | `<file>#prompt:<name>`                    |

The name of an agent, and its arguments, may stand in a `const`, a list, a
table, a class field, a parameter or a file that is imported: `spawn(AGENT, …)`,
`AGENTS.map((a) => execFileSync(a, ['-p', q]))`, `spawn(BIN[key], …)`. That is
one place for each such call, with the id `<file>#agent-cli:claude/codex:1` when
it may start one of several agents. A list of names that nothing starts is none.
When a call that starts a program (`spawn`, `exec`, `$`) gets a name or
arguments that the code does not write out, and the file or one that it imports
writes the name of an agent, the file is named under "What I could not see".

Direct calls to `openai`, `@anthropic-ai/sdk`, `@google/genai` and `ollama` get
the same classes ([below](#direct-sdk-calls)). `<n>` counts that callee in the
file. **Provider and locality** come from the factory that the call names, there
or in a `const`, also one that another file exports: `anthropic`, `google` and
`openai` models (or their `createX` factories) from `@ai-sdk/*` are `cloud`;
`createOpenAI({ baseURL })` is `openai-compatible`, `local` when the URL is a
`localhost`/`127.0.0.1` literal, also as what a setting falls back to
(`LLM_URL ?? 'http://localhost:11434/v1'`), or
`process.env.LOCAL_MODEL_ENDPOINT`/`OLLAMA_URL`, otherwise `unknown`. The
community packages for Ollama (`ollama-ai-provider`, `ollama-ai-provider-v2`,
`ai-sdk-ollama`) are `ollama`/`local`, or `unknown` with another `baseURL` or a
`client` of their own. In any other package that a `package.json` lists and that
is no package of the repository (`groq('…')` from `@ai-sdk/groq`), the provider
and its locality are `unknown`, `local` with such a `baseURL`. The embeddings
`fetch` is `ollama`/`local`. Agent CLIs map `codex`, `claude`, `gemini`/`agy` to
`cloud` and `ollama` to `local`; a command that may start several of them is
`dynamic`, with each as a candidate; the MCP surface is `mcp-client`/`dynamic`;
a prompt is `agent-host`/`dynamic` with candidates from its frontmatter
`targets`. A client built behind a condition (`key ? createAnthropic() : null`)
is read when only one branch gives a client. A model passed in from elsewhere is
`dynamic`, with every provider that has a factory call in the tree as a
candidate. `modelId` is the string literal in the call's `model` property, or
the one given to one of these factories there; otherwise `null`. A `const`, also
one that another file exports, and a class field that is set once are read. A
string that a function of the project gets (`pick('gpt-4o-mini')`) may be a key
and is never shown as the model id. When it looks like a small model, or a small
model is what that function gives back, the default of a parameter or one of the
values of a class field, `smallModelIn` names the file to open: the one the
function comes from, or else the place of the call. It also names the call when
the code does not tell the address of an Ollama or an OpenAI-compatible server
(`createOllama({ baseURL: process.env.LLM_URL })`): the model may run on this
machine, so the checks for small models are unknown, not dropped, unless only
its maker runs that model (`gpt-5`, `claude-opus-5-5`).

### Languages

| Read by             | Languages                                                                                                               | What is found                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| parsed              | TypeScript, JavaScript                                                                                                  | every class above, from the syntax tree, and provider hosts                                                  |
| SDK rules           | Python, Go, Rust, JVM, .NET, Ruby, PHP, Swift, Dart, Elixir                                                             | calls of the SDKs in [`ai-rules.ts`](../packages/core/src/lib/stack/ai-rules.ts), provider hosts, agent CLIs |
| provider hosts only | code outside the table (shell, C, C++, Lua, R, …; the list is in [`stack.ts`](../packages/core/src/lib/stack/stack.ts)) | provider hosts, agent CLIs                                                                                   |

TypeScript and JavaScript get every check. In a language of the second row the
script confirms the checks that it can follow
([which ones](#checks-in-other-languages)). Where it cannot, it says "could not
tell" and names the file. In a language of the third row it only looks for
addresses and commands. The code for a missing check comes in TypeScript,
JavaScript, Python, Go, Java, Kotlin, C#, Ruby, PHP and Rust; for any other
language the report gives the steps in words.

- **SDK rules** apply to a file that imports the SDK, or names its module in
  Elixir. The id is `<file>#<call>:<n>` (`svc/app.py#responses.create:1`).
  Comments and strings are skipped by a small lexer (`lex.ts`), not a parser.
  Each known AI package a file imports without a known call form is named under
  "What I could not see".
- **AI packages without rules** (LangChain, LlamaIndex, Pydantic AI, Spring AI,
  Semantic Kernel, Bedrock's own SDKs and more; the lists are `UNREAD` and, for
  TypeScript and JavaScript, `UNREAD_PACKAGES` in the same file) are not read: a
  file that imports one is named under "What I could not see". It is not counted
  as a place that uses AI, so it has no gap and no passed check, and the first
  lines of the report say how many such files there are. A package that is on no
  list is not named, and neither is a TypeScript import whose names are used
  only as types.
- **Uses of `ai` without rules** are named in the same way: an agent
  (`ToolLoopAgent`), images, speech, a transcript, `rerank` and the like by
  their name, and `ai` itself when its calls may be hidden behind
  `await import('ai')`, a `require` other than in a `const` at the top, a
  re-export or a wrapper and none was found in the file. An SDK with rules that
  is imported in Deno's way (`npm:openai@6`, `jsr:@openai/openai`,
  `https://esm.sh/openai`) is named too, since the rules know the plain name
  only.
- **Provider hosts** are `api.openai.com`, `api.anthropic.com`,
  `generativelanguage.googleapis.com`, `*.openai.azure.com`,
  `bedrock-runtime.*.amazonaws.com` (cloud) and Ollama on `localhost:11434` or
  `127.0.0.1:11434` (local), at the start of a string or in bare code such as
  `curl https://…`. The id is `<file>#endpoint:<n>`. A path that only lists or
  manages models (`/v1/models`, `/v1/models/<id>`, `/api/tags`) does not count,
  and neither does a page (`https://api.openai.com/docs`) or a host with other
  words after it, as in a message.
- **A host that is only named** is not a place: one that the code compares
  (`url.host === 'api.openai.com'`, `case`), looks up (the key of a table,
  `u.startsWith('https://api.openai.com')`), or gives to a plain element of a
  page (`<input placeholder="https://api.openai.com/v1" />`). A host without a
  path in a plain list (`new Set(['api.openai.com'])`) is taken for an allowed
  or a blocked one, unless the file also has a path to call on it
  (`/v1/responses`).
- **An agent whose name stands in a variable** (`AGENT = "claude"`, then
  `[AGENT, "-p", q]`) is found when the file sets that name to a text. When it
  does not (`for a in AGENTS`), and the file writes the name of an agent, the
  file is named under "What I could not see".
- **An address given to a client** is not a second place. In a file with SDK
  calls, a URL without a call path (`http://localhost:11434/v1`) that is local,
  belongs to the provider of one of those calls, or is written as a base URL, is
  taken as a client's setting. When it is local or another provider's, the calls
  are `dynamic`, with every provider as a candidate, unless the file has its own
  Ollama client and sets no base URL. An address written inside its own
  provider's client (`Anthropic(base_url="https://api.anthropic.com")`) counts
  for that provider's calls only; one set in a builder chain (Java, Rust) counts
  for every call. With a base URL the rules cannot read, the locality is
  `unknown`, not `cloud`, unless a readable address is held in a variable: that
  is taken as the one the client uses.
- **An address in another file than the call** is followed in TypeScript and
  JavaScript, by name from the address to the client and the model that get it.
  When a listed call asks it, it is a setting of that call; a call whose own
  model could not be read is then `dynamic`, with the provider of the address as
  a candidate. A client that a class or an object keeps is followed to each file
  that reads it there; when it is `private`, `protected` or `#x`, only its class
  and the classes above and below it are read. The address stays a place when no
  listed call comes to it, and when a request that is not listed uses it too (a
  `fetch` of its `/api/chat`). When it goes to code that is not followed (a
  container, a package, an `export let`, a file loaded with `import()`, a Vue or
  Svelte file) and a listed call may get it there, it stays a place, but each
  check of it is `?`: `mayBeAskedIn` names the files to open, and "What I could
  not see" has a line about it. In the other languages no client is followed.
  There an address stays a place too, with `?` for each check when a call in
  another file uses the SDK that this file imports and does not call, or when a
  call has a base URL that the rules cannot read. A file with the path of a
  request of its own (`/api/chat`) keeps its gaps in the second case.
- **A key name or a model id alone is not a place**: settings and setup code
  name them without calling a model. A model id written inside a call is its
  `modelId`.
- **Tests** in other languages (`test_*.py`, `conftest.py`, `*_test.go`,
  `*Test.java`, `*_spec.rb`, a `test`, `tests` or `spec` folder, …) hold no
  places. They are read for the prompts and the code they may check. In
  TypeScript and JavaScript the same names hide provider hosts only. Markdown
  and config files are never read as code.
- In other languages a file over 1 MB, a binary file, and files past 50 MB in
  one run are not read. In TypeScript and JavaScript a file whose code is nested
  more than 1,500 levels deep (generated code, as a rule) is not read. A `.sh`
  file that a script names is read only when it is a plain file inside the
  repository, not a folder or a link to another place. A folder or file at the
  root whose name starts with `~` or a drive (`c:`), and a name with a
  backslash, is not read either, since a path like that points to another place.
  Each is named under "What I could not see", and the rest of the report is
  made.
- A package script that runs a program which is not in the repository
  (`"lint:prompts": "node scripts/lint.mjs"` with no such file) counts as if it
  were not there: it checks nothing. It is named under "What I could not see". A
  program in a folder that a build writes (`dist`, `build`, `out` and the like),
  or beside a TypeScript file of the same name, need not be there.

### Output schemas

An AI SDK call earns `CL-TYPE` by its output only when that output is given a
shape: `Output.object({ schema })`, `Output.array({ element })`,
`Output.choice({ options })`, or `generateObject` with a `schema` or fixed
`enum` values. `Output.json()` and `output: 'no-schema'` ask for JSON of any
shape, so the answer still needs a check of its own, before its `output` or
`object` is read. A `jsonSchema(…)` without `validate` only tells the model the
shape: the SDK checks nothing, so `CL-TYPE` is `?` unless the code checks the
answer itself. The same goes for a `validate` that never says no: it gives
`success: true` on every way, and nothing in it throws. When the output cannot
be read (passed in, imported or made by another function), `CL-TYPE` and the LR7
checks that were not met are unknown (`?`).

### Checks in other languages

In Go, Java, Kotlin, C#, Ruby, PHP, Rust, Swift, Dart and Elixir the script
reads tests, evals, project settings and the steps of a `pull_request` workflow.
A ✓ needs proof, and so does a gap. Everything else is `?`, and the report names
the files to open. [Python](#python-tests-and-gates) has rules of its own for
tests and gates.

| Check      | ✓                                                                                                                                                                                             | Gap                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CL-TEST`  | a test surely comes to the function that makes the call, directly or through functions that call it, and nothing says that the test may not run, the project's settings included              | none: no place requires it                                                                                                                                                  |
| `CL-GATE`  | a `pull_request` step runs such a test, and fails with it                                                                                                                                     | no test can reach the call, or no `pull_request` step may run one                                                                                                           |
| `CL-EVAL`  | a file with `eval` or `evals` as a word of its path asks for the call, directly or through functions that do: a program, a test, or a script that leads to it when it starts (also in Python) | nothing in the repository is named an eval or names an eval tool, or every eval there surely runs something else; the files of a judge in TypeScript with a record are none |
| `CL-JUDGE` | a judge in TypeScript or JavaScript with a record that names the file of the call, measured as [the judge rule](#the-judge-rule) asks                                                         | there is no `.ai/judge-calibration.json`; with one that proves no judge for this call it is `?`                                                                             |

- **The call itself.** A test proves nothing when it only uses other code of
  that file, or a function that the call uses, or when it has the name of the
  function in a text. The way goes from function to function, over any number of
  files. A method counts only on a value that is surely of its class: made here
  (`new Trips(client)`), or given to a class that gets it from the test. When
  the value is of an interface, a trait or a protocol, or the code does not say
  its type, a fake of the test may stand there: `?`. The same holds when the
  test has a mock of the class or a class made from it, or puts another function
  in its place (`complete = func…`, `allow(trips).to receive(:plan)`).
- **A clear way to the call.** A test counts only when nothing can leave it
  before the call. No `return`, `break` or exit stands above the call, and
  neither the call nor the test stands in a condition (`if`, `case`,
  `guard … else`, `?.`). So a call after `if key == "" { return }` gives `?`. A
  line that can only fail the test (`t.Fatal`, an assertion, a thrown error) is
  fine, and so is a loop over cases. The same holds for what the test makes in
  its fields, its set-up and its own functions, and for a helper that gets the
  call (`withKey(t, func() { … })`): the helper must surely run it.
- **An empty text or list.** When the code may end before the call with what the
  test gives (`if (text.isBlank()) return "";`), and no other question is asked,
  the test gives `?`. A loop over an empty list ends nothing, so that test keeps
  its ✓.
- **The step** must run all tests of a folder: `go test ./...`, `cargo test`,
  `mvn verify`, `./gradlew test`, `sbt test`, `dotnet test`, `rspec`,
  `rails test`, `phpunit`, `pest`, `swift test`, `dart test`, `flutter test` or
  `mix test`, with options that leave no test out. A filter, a list of packages,
  `|| true`, `continue-on-error`, an `if:`, or a variable such as `GOFLAGS` or
  `SPEC_OPTS` gives `?`. `dotnet test --filter "kind!=eval"` counts for all
  tests without that trait. `composer test` counts for what the `test` script of
  the `composer.json` in that folder runs. A Rakefile is not read, so
  `bundle exec rake` gives `?`. `dotnet test` may name a solution or a project
  file, and `phpunit`, `pest` and `php artisan test` a folder: then only the
  tests in there count.
- **The test** must be where the tool looks for it, in a project that the run
  takes: a nested `go.mod` is a project of its own, and a nested `Cargo.toml`,
  `pom.xml`, Gradle build or C# project counts only when the outer one lists it
  (`members`, `<module>`, `include`, a solution). A build that Gradle only
  includes (`includeBuild`) is not in that list. At the top of an Elixir
  umbrella, `mix test` takes the tests of its `apps/`. PHPUnit needs a
  `phpunit.xml` with a suite that has the test, unless the command names the
  folder. A setting that leaves tests out (`.rspec`, `pom.xml`, `build.gradle`,
  `dart_test.yaml`, …) gives `?`. `CL-TEST` asks the same without a workflow:
  the plain command of the test tool (`go test ./...`, `mvn test`, `phpunit`,
  `mix test`, …), run in a folder above the test, must take it. An app of Xcode
  needs a folder whose name ends in `Tests`.
- **A test that may not run** gives `?`: it has a skip mark, a build line, or a
  mark that ties it to a system or a setting (`[Platform("Win")]`,
  `#[RequiresPhp]`, `@Test(enabled = false)`), or a base class, a helper or a
  `TestMain` may switch it off. So does a mark on another test that lets only
  that one run (`fit`, `solo: true`, a `:focus` filter of RSpec), a mark for a
  newer system than the package asks for (`@available`), and in Go a function of
  a library that may skip the test. So does a file that Go does not read
  (`_ask_test.go`) or reads on one system only (`ask_windows_test.go`), a Dart
  test for the browser, and a test class that is abstract. In C# only the
  attributes of xUnit, NUnit and MSTest prove a test: another one, such as
  `[LiveFact]` or `[RetryFact]`, may ask for something first. An eval may have
  one that its own file makes from those
  (`class LiveFactAttribute : FactAttribute`).
- **A Java test of a Kotlin file** uses it by the class that holds its
  functions: `AskKt.ask(…)` for `ask` in `Ask.kt`.
- **A test inside a Rust file** counts when it calls the function around the AI
  call by its name, by a path to this module (`super::ask`), or on a value made
  from its type. The same name on another value (`tx.send(1)`) or by another
  path (`cache::ask`) gives `?`.
- **A test that may reach any file** never leads to a gap: it starts a program,
  calls a web address, gets its objects from a container, or names an address or
  a command that Rails or Laravel resolves. Every Rails test in a folder for
  requests, pages or controllers (`spec/requests`, `test/integration`, …) is one
  of these. A test in another language that calls a running program does the
  same when a pull request runs it.
- **The filters** of a `pull_request` trigger (`paths`, `paths-ignore`,
  `branches`, `types`) are read in every language. A workflow that a change of
  the file does not start is no gate. One that may not start gives `?`.
- **An eval** is found by name: `eval` or `evals` as a word of its path. Only
  these two words, together with the proof that it runs the call, give a ✓: a
  program or a test, or a script that calls the code when it starts. A list of
  routes, settings, a class or a job that only names the code gives `?`, and so
  does an eval whose code has `fake`, `mock` or `stub` in a name, or that puts
  something of its own in the place of the model. An eval also has to judge: one
  that only prints or keeps the answers gives `?`. A path with `evaluation`,
  `evaluate` or `evaluator` gives `?` at most, since products use these words
  too, and so does a tool such as promptfoo, DeepEval or Ragas in code or
  settings. A program that waits for requests, code that the product uses, and
  the file of the call itself give no ✓ either. A tool in a comment is no
  evidence.
- The possible damage stays `?`, unless the path gives level 3.

### The code around a call in other languages

In Python and in the ten languages above, `CL-TYPE` and the LR7 checks are read
from the code around the call: from the input to the place where the answer is
used, in the function of the call and in those that call it. Here too a ✓ needs
a listed proof, a gap needs that nothing on the way may be the check, and all
else is `?` with the place to open.

| Check                | ✓                                                                                                                                                                                                                         | Gap                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CL-TYPE`            | the answer is read into a type that fails when a field is missing, the code tests the fields and stops, or the call asks for a shape that the service or the library keeps to (`strict: true`, `response_model`, `parse`) | the answer is read as data without such a check, also into a type that accepts an answer without its fields: the evidence names the type. Plain text gives `?` |
| `LR7-context-budget` | every part that is not written in the code is cut or refused above a size                                                                                                                                                 | nothing on the way looks like a limit                                                                                                                          |
| `LR7-retry`          | a loop, a second call or a known library asks again when the check fails                                                                                                                                                  | the answer is read as data, and nothing on the way asks again                                                                                                  |
| `LR7-schema-tools`   | the call does not ask for tools and a fixed shape at once                                                                                                                                                                 | it asks for both                                                                                                                                               |

- **Who calls the function.** Every file of the same language that holds its
  name is read, without the tests and the evals. When a caller may be hidden, no
  gap is given: a file that was not read, the name in a string, a function that
  is handed on without a call, or a type that another file makes while nobody
  calls the function by its name.
- **Marks and lines of the class** (`@guarded`, `before_action :check`,
  `plug :check`) may be the check, so they give `?`. Routes, logs and words for
  the compiler or the framework (`@app.post`, `@Override`, `@Transactional`) are
  known to change nothing.
- **What another file declares** is not read yet: a type, a helper or a prompt
  text from there gives `?`.

These right forms are not known, and end as `?` too:

- a call or an answer in one branch that is checked after the branch;
- a field that is read with a default (`get("a", "")`, `?? ""`) and tested
  later, and, outside Go, a test with an empty text (`== ""`);
- `json_schema` without a written `strict: true`, when the code does not check
  the answer;
- `for … else: raise`, and `if tries < 3: continue` with the `raise` behind it;
- a handler written as a lambda (a C# minimal API), a Ruby function without
  brackets, a pattern as a parameter in Elixir, a PHP method with an attribute;
- for the second try: an answer that goes straight to a function which the file
  does not show (`parse(ask(doc))`);
- for the limit: a prompt that is set outside the function, a width in a format
  (`%.500s`), and a chat service that keeps earlier questions.

### Direct SDK calls

In TypeScript and JavaScript, a call straight to one of these SDKs is found by
its whole member chain (`client.chat.completions.create(…)`), from the same
[`ai-rules.ts`](../packages/core/src/lib/stack/ai-rules.ts). The id is
`<file>#<call>:<n>` (`src/a.ts#responses.create:1`).

| Package             | Calls                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `openai`            | `responses.create`, `.parse`, `.stream`; `chat.completions.create`, `.parse`, `.stream`, `.runTools`; `embeddings.create`                                    |
| `@anthropic-ai/sdk` | `messages.create`, `.parse`, `.stream`; the same under `beta.messages`, and its `.toolRunner`                                                                |
| `@google/genai`     | `models.generateContent`, `.generateContentStream`, `.embedContent`; `interactions.create`; `sendMessage`, `sendMessageStream` of a chat from `chats.create` |
| `ollama`            | `chat`, `generate`, `embed`, `embeddings`, on the default export or a `new Ollama()`                                                                         |

- **The client is traced**, not guessed: built in place, held in a `const`, in a
  variable that gets one client (`client ??= new OpenAI()`) or in a class field
  that is set once, or exported by a file imported relatively (one step); a
  resource may be held in a `const` (`const c = client.chat.completions`). A
  client that comes in from outside, as a parameter, a field of the constructor
  or a part of a typed object, is known by its type (`client: OpenAI`, also from
  an `import type`) or by its default (`client = new OpenAI()`). That says which
  SDK it is, not where it points to, so its provider is `openai-compatible` (or
  that of the SDK) with the locality `unknown`. A known call on any other client
  is no place; its file is named under "What I could not see", and so are an
  import that leads to no known call and the known client's other calls that
  reach a model (`images.generate`, `messages.batches.create`, …).
- **Options** are read at the call or from a `const` object, also one spread
  into the call. When they cannot be read (`create(params)`, a format passed in,
  an object changed after it is made), `CL-TYPE` and the LR7 checks that were
  not met are unknown (`?`). A plain-text format (`{ type: 'text' }`) is no
  output shape. JSON of any shape (`json_object`, Ollama's `'json'`) makes the
  call `structured-output` but does not earn `CL-TYPE`: nothing says what the
  JSON holds. The same goes for `….parse`: without a schema format it is a plain
  call. OpenAI keeps to a `json_schema` format (`response_format`,
  `text.format`) only with `strict: true`. Without it, or when it is not written
  where the script can read it, `CL-TYPE` is `?` unless the code checks the
  answer. `zodResponseFormat` and `zodTextFormat` of `openai/helpers/zod` set it
  themselves. A chat message uses its chat's model, and the chat's `config`
  unless it has its own.
- **Provider**: `ollama` is `local`, the others `cloud`, unless the client is
  given an address (`baseURL`, `endpoint`, `httpOptions.baseUrl`, `host`). A
  local one gives `local`, a known provider's host that provider, and one that
  cannot be read `unknown`.
- `maxRetries` repeats a failed request, not a bad answer, so it is no retry.

**What is unknown there.** The controls below are read from TypeScript,
JavaScript, `package.json`, hooks and workflows. For a place in another
language, the possible damage (unless its path gives level 3) is **unknown**,
not absent. `CL-TYPE` and the LR7 checks are read from
[the code around the call](#the-code-around-a-call-in-other-languages), and its
gate, evals and judge by [rules of their own](#checks-in-other-languages): each
of these can be present, absent or unknown, and the report says so. Python is
read further: what it could damage is known, and its tests and gate have
[their own rules](#python-tests-and-gates) too. A provider host in a parsed file
has only `CL-TYPE` and the LR7 checks unknown. A prompt's checks are unknown
when the repository has no `package.json`, where its checks and evals are read,
or when code or a test in a language read by SDK rules may check it: a string
there names the prompt's file or folder, the code lists files (`glob`,
`os.walk`, `Dir[`, `filepath.Walk`, a `//go:embed` of a folder, `git ls-files`,
…), or such a file was not read. When a CI file or a pull-request step is not
read (another CI, a workflow that does not parse, an action outside the known
ones, a test or a check in a folder or a package that a variable names), a
missing `CL-GATE` is unknown for every parsed file and prompt. It is also
unknown for a file whose test a step may run but need not: the step, its job or
the command has a condition (`if:`, `if …; then`, a loop) or its failure is lost
(`|| true`, `| tee`, `continue-on-error`); the runner names other paths, has a
flag that may choose some tests (`-t`, `--project`, `--shard=1/4`) or a config
that is not there; or something named after tests is run by a program outside
the fixed list (`make test`, `nx test`, `doppler run -- jest`,
`pnpm run /^test:/`, `node test/run.js`). The filters of the `pull_request`
trigger (`paths`, `paths-ignore`, `branches`, `types`) are read too: a workflow
that a change of the file never starts is no gate, and one that may not start
leaves it unknown. A command in a comment or in a text (`echo "npm test"`), and
one that only installs or lists (`npm install jest`, `jest --listTests`), runs
nothing. `t` and `tst` without `run` are the script `test` for npm and pnpm. A
`validate*`, `lint*` or `check*` script may also run a TypeScript or JavaScript
program, directly or through `.sh` files that may call each other. Such a file
counts when a command runs it, by its name or with a shell (`bash`, `sh`, `zsh`,
`source`), also behind a setting (`A=b`), `timeout 60`, `npx`, `dotenv --`,
`xargs` and the like, and in the commands of `concurrently` and `bash -c`; one
that is only named or read (`echo "bash x.sh"`, `shellcheck x.sh`,
`bash -n x.sh`) does not, nor does the word after `--ignore`, `--exclude` and
the like. Behind a program that may not run it (`docker run img ./x.sh`), a
missing check is unknown. When that program names the prompt or its folder, a
missing `CL-TYPE` is unknown, and so is a missing `CL-GATE` when a pull request
runs the script: naming a folder does not prove a check. A pull-request step
that runs such a program (`node`, `tsx`, `ts-node`, `bun` or `deno`, also after
`npx` or `pnpm exec`) or a `.sh` file, itself or through a package script with
another name, makes both unknown in the same way: nothing says whether it is a
check. A test that names the prompt or its folder in one path does the same. A
test that imports `child_process` may start the code it names: when a pull
request runs that test, a missing `CL-GATE` is unknown for the file at the path
it names, or else for every file with the name of the program (`dist/server.mjs`
may be built from `src/server/index.ts`), and for the files these import. An
import that is not a relative path to a scanned file does the same, in the test
or in a file on the way (`@/llm`, `@app/llm`, `src/llm`, `../dist/llm.js`): it
may be every file with that last name. Two kinds are followed instead: an alias
in the `paths` of a `tsconfig.json` beside a `package.json`, and the name of a
package of the repository whose `exports` or `main` names a scanned file. Any
other name of such a package may be every file in its folder when none there has
that name, and so may the other name that a `package.json` gives it
(`"brain": "workspace:@acme/core@*"`, `npm:`, `file:`, `link:` or a path) and a
name with `#`. A module of Node and any other package that a `package.json`
lists are no such import. The same holds for a test file without one test that
surely runs: all are skipped (`it.skip`, `xit`, `describe.skip`, `it.todo`,
`{ skip: true }`), depend on a condition (`it.skipIf`, `if (key) it(…)`,
`const live = key ? describe : describe.skip`) or have another name than `it`,
`test`, `specify` or `Deno.test`. And it holds for a test, or for an eval with
`CL-EVAL`, that imports the file and surely runs nothing that leads to the call.
A way goes from a function, a class or a variable that the test uses to what
that names, in its own file and in others, so a constant beside the call is no
way to it. Nor is another method of its class or of its object: what is in a
method counts only when code on the way asks for its name (`chat.say`). A file
that is only loaded counts for what it runs at once, not for what it hands over
(`app.post('/ask', ask)`). What a server runs for a route counts only when the
test asks for that route (`routes.ts`): the method and the whole path have to
fit, with the paths of the routers around it (`app.use('/api', router)`,
`{ prefix: '/api' }`) and with a value for a parameter (`/ask/:id`). Read are
`request(app).post('/ask')` of `supertest` and `chai-http`,
`app.inject({ method, url })`, `app.request('/ask', { method })`,
`app.fetch(new Request(…))` and `fetch` to a server on this machine. A request
in another form (`axios`, the agent in a `let`), a path or a prefix that the
code puts together, and a request for another route prove nothing, and the check
is `?`. The test uses nothing when it never calls what it imports, only looks at
it (`typeof ask`, `expect(ask).toBeDefined()`), or when a `return`, a skip
(`ctx.skip()`), a `process.exit(0)`, a condition or a `case` above may leave the
use out. A branch that only fails (`throw`, `process.exit(1)`), a loop over
cases and `if (process.env.CI)` leave nothing out. A loop, an `each` or a `map`
over a list with nothing in it does (`empty-cases.ts`): a written `[]` that
nothing fills, also in another file, or a small file with data that holds none
(`[]`, `{ "cases": [] }`, a `.jsonl` without a line). So does a helper that gets
such a list. A file that a test mocks is no way from that test to the code
behind it. When the whole file is replaced (`jest.mock('./llm')`,
`vi.mock('./llm', () => ({ … }))` at the top) and nothing else leads there, the
gate is absent. It is unknown when the real code may still run: the mock asks
for it (`requireActual`, `importOriginal`, `{ spy: true }`), is set or taken
away later (`doMock`, `unmock`), names the file by an alias, only replaces a
function (`spyOn(llm, 'ask')`), or is in a helper or in a file for all tests
(`jest.setup.ts`). A test that names a code file by a relative path in any other
call may load it, so that is unknown too. So is the gate of every code file when
a pull request runs a test that hides what it runs, itself or in a helper for
tests: it asks the running app by an address, loads what a variable or a pattern
names, or starts a program that is not written there, as for an eval below. The
code that a test imports is not looked at for this. The settings of the runner
are read as well: `jest.config.*` (from the runner's folder up to the nearest
`package.json`) or `jest` in that `package.json`, `vitest.config.*` or
`vite.config.*`, `playwright.config.*`, and the file after `--config`. A test is
run only when the runner takes its name and each key that chooses files
(`testMatch`, `testRegex`, `testPathIgnorePatterns`, `roots`, `rootDir`,
`include`, `exclude`, `dir`, `testDir`, `testIgnore`) is plain text and takes
it. In settings with another form (`projects`, a list that depends on a
condition, settings from a package), or when a key leaves the test out, the gate
is unknown. Such a test gives no `CL-TEST` either (`tests-taken.ts`): the
settings are then those of any script, step or shell file that starts the tool
of the test, or, when none does, those that the tool finds by itself. For
`mocha`, `ava`, `bun test` and `deno test` a key that chooses files makes it
unknown. A file with tests and another name (`checks/a.check.ts`) counts as a
test when the settings take that name, or when `node --test` or `mocha` gets its
path or a pattern for it. The gate is unknown when the runner gets only its
folder, when it is in the folder `test` or the like that `mocha`, `ava` and Node
take by themselves, or when it has no test and Node runs it as one. `CL-EVAL` is
unknown where something looks like an eval and is not followed. That holds for
every place when a script or a workflow with a name for evals (`evals`,
`evaluate`) runs a program that is not in the row of evals in the table below
(`promptfoo eval`, `braintrust eval`, `make eval`), a file that was not scanned
(`dist/eval.js`), or a test runner with a config of its own that does not name
the files; and when any other script or step runs a program with `eval` in its
name or arguments. The same holds when an eval is in a file that is not parsed:
a program in another language or a notebook with the name of an eval
(`evals/run.py`, `evals/chat.ipynb`), the settings of promptfoo
(`promptfooconfig.yaml`), or a `Makefile`, `justfile`, `Taskfile.yml`,
`deno.json` or `project.json` whose text runs one (`eval:`). A shell file for
evals is read, whatever starts it. For the places that a file leads to it holds
when such a script only may run that file or gets it as an argument, when the
file has the name of an eval (`evals/run.ts`, `src/chat.eval.ts`) and nothing is
known to run it, and when an alias is on the way. It holds too for a test that a
setting may leave out (`describe.skipIf(!key)`) and that does not replace the
model: such a test mostly asks the real one. An eval is also not followed when
it, or a file that it imports, hides what it runs: it starts a program that is
not written there as a file of the repository (`spawn(bin, args)`,
`node dist/a.js`), sends a request to an address on this machine or to one that
is not written (`fetch('http://localhost:3000/…')`, a base address from the
settings with no default, `axios`, `supertest`, `playwright` and the like), or
loads a module that a variable names (`import(file)`, `import.meta.glob`). Then
every place is unknown. When it starts or names a file of the repository, those
that this file leads to are. An agent that it starts (`claude -p`, the kits of
the agents) may read any prompt, so prompts are unknown. What an eval mocks
counts as for a test: code that it replaces as a whole is not covered, and code
whose real form may still run is unknown. An eval measures the real model, so it
is also unknown when it replaces what makes the call: the package
(`vi.mock('ai')`), the client or the model in a file of its own, all requests
(`fetch`, `msw`, `nock`) or the model itself (`ai/test`). A test may replace
these. An eval also has to judge: one that only shows or keeps its answers, or
prints how long they are, is unknown, and so is one whose cases are not there. A
test that wants the model not to be asked
(`expect(create).not.toHaveBeenCalled()`), or whose wanted answer is what the
code gives before the call (`''` for an empty text, a refused request), is no
proof of the call. An eval that only looks whether there is an answer
(`assert answer`, `answer.length > 0`, `typeof answer === 'string'`) is unknown
too, because any answer passes it: add a case whose right answer you know. A
check of what the answer says, of a part of it (`answer.isRefund`), of its form
or of a real limit on its length judges it. A script for evals that runs nothing
(`"eval": "echo todo"`) says that there is none yet. An MCP server's `CL-TYPE`
is unknown when a function that takes the tool arguments was not found, or when
it reads them after a check whose failure may not stop it: the answer is only
logged, is given to another function, or is tested by an `if` that goes on. One
that reads them with no check before is always a gap. The `CL-TYPE` of an agent
command in an array is unknown when no `spawnSync`, `execFileSync` or `execSync`
in the same function runs it, and that of one after `$` always; a call that gets
the command's name runs it itself. That of a `text-generation` or `tool-use`
call, and of an agent command that such a call runs, is unknown when the
function neither checks the answer nor reads it as data (the text with
`JSON.parse`, the input of a tool): it may never be used as data. With a check,
it is a gap when the data is used before the check, in a branch without it, or
after a failure that does not stop the code. It is unknown when that is not
sure: a field was only looked at, its type was asked for by hand, the `parse` is
not surely one of a schema, a function that may check it got the data, only a
part of it was checked, a function of the project made the value that the check
gets, or the raw text is saved, returned or given away as well. A name in a
comment is no evidence, and no evidence ever gives ✓. The matrix prints `?`, the
score counts them as met, and the priority is a lower bound, so an unknown never
raises a priority and never makes a ranked gap. Each place in `graph.json` lists
them in `unknown`, also when its priority is exact, and `notes` there gives the
files behind them, when a detector named any. In another language the call facts
(`usesTools`, `hasRetry`, …) are always `false`: they come from the syntax tree.

**Safeguards** (LR7), read from the call and its enclosing function: `hasRetry`
is a `repairText` or `repairToolCall` key (or their older names, with
`experimental_` in front), a loop that wraps the call in its own `try` or parses
the call's own result, or a `pRetry`/`retry`/`withRetry`/`backoff` callback; the
function around the call may also be given to one by its name (`pRetry(ask)`) or
be called in its callback. A repair counts only when it is a function that can
give something back; `undefined` is no repair, and a flag that may be off is
unknown (`?`). The retry must surely run the call again after every failure,
else it is unknown: the `try` waits for the answer (`await`), it may run more
than once (not `retries: 0`), a success ends the loop (`return`, `break`) and a
failure does not, which is not so for a loop over data. Only a count or a time
limit may end it (`if (i === 2) throw error`); a condition on the error
(`if (error.code !== 'ECONNRESET') throw error`), or a function that gets it and
may throw, can leave out the bad answers. A `pRetry` counts with counts and
delays only: any other option (`shouldRetry`), an `AbortError` or a `catch` that
keeps the failure inside makes it unknown. The code of an own `retry()` is read
in the same way. And a streamed answer (`streamText`, `streamObject`,
`stream: true`) is waited for inside (`await result.object`, `.text` or
`.output`, `for await` over the stream), since it fails while it is read. It is
unknown too when something else may run the call again: the function around it
calls itself, is called again in a `catch` or a loop, or is given to a function
that is not known to run it once, or a name, an option or a decorator around it
says `retry`, `backoff` or `attempts`. The callers are followed through three
functions, also in the files that import this one. When the model comes from
`ai-sdk-ollama`, the retry is unknown as well: that package asks again by itself
unless it is told not to. `hasContextBudget` is `providerOptions.ollama.num_ctx`
or `providerOptions.ollama.options.num_ctx` (`options.num_ctx` for `ollama`),
`options.num_ctx` or `numCtx` in the settings of the model
(`ollama('gemma4:12b', { numCtx: 8192 })`), or `truncate`, `truncateToTokens`,
`trimToBudget`, `fitToContext` or `capJson` in what the call sends (`prompt`,
`messages`, `value`, `values`, `input`, `contents`, …) or spread into the call
(`...input`, also as in `...fitToContext({ input, modelId })`), when no later
property sets that input again. The function may be called right there or in a
`const`, which may belong to a function around the call, so a call in a
`withRetry` callback counts too. When such a function is in the project, it is
read: it counts only when it surely cuts or refuses what is too long, with a
size that is written there or given at the call. Texts written in the code may
stand beside the cut one. With any other value beside it (a template, `+`, the
other branch of a condition, one more message), the budget is unknown (`?`). A
limit on the system text says nothing about the rest, and `countTokens` and
`estimateTokens` count only in a condition that chooses the input, or in an `if`
before the call that leaves the function when there are too many
(`if (countTokens(doc) > MAX) throw …`). The length of a text counts in the same
way (`if (doc.length > 8000) throw …`, or `return`), under four conditions: the
text is sent as it is, in a template or trimmed; it surely is a text, by its
type (`doc: string`), its value (`await readFile(…)`, `parts.join('\n')`) or
`typeof doc !== 'string' ||` in the same condition, for the length of a list
counts its parts; the number is written in the code (`8000`, `8 * 1024`, a
`const`, also of another file); and nothing sets the text again after it. A
limit in a callback (`messages.map((m) => truncate(m))`) cuts each part, not the
whole, and does not count. The budget is unknown too when the code may put more
into the cut value (`messages.push(…)`, a function that gets the list), when the
system text is not written in the code (a parameter, a text with a date), when
the options are changed after they are written (`options.prompt = doc`), when a
spread beside it cannot be read, and when the cut is made in a function of the
project that the input goes through. It is unknown as well when something else
may keep the input small: a cut by hand (`slice`, `substring`, `splice`,
`Math.min`), any other condition on a length, a function of a package that gets
the text, or a helper that does one of these or cannot be read. So is an input
that such a function may refuse (`if (!isWithinTokenLimit(doc, 4000)) throw …`,
`assertShort(doc)`), or of which it made parts, with one call for each
(`for (const part of split(doc))`). A parameter is followed to the places that
call the function, through three functions: a cut, a condition or an unknown
function there makes the budget unknown, never met, for another caller may not
have it. It is a gap only when the input is surely sent as it is: a parameter, a
file or a request, also joined, trimmed or put in a template. When a file that
imports the call directly uses one of these functions, the budget is unknown
too: it may limit this input or another. `maxOutputTokens` caps output, not
context, so it never counts.

**What it could damage** (`blast`), from the place's own file and the files that
import it, tests left out (for the MCP surface, also the files it imports): `0`
none, `1` file writes from `fs`, `2` `child_process`, `http(s)`, `net` or a
`fetch`, `3` a Prisma write or an `auth`, `payments`, `billing` or `migrations`
path segment. For a prompt it is `2` with `mcp` in its `modes`, `1` with
`write`.

In Python: `1` is an `open` in a write mode, `write_text`, `write_bytes`,
`shutil`, `os.remove`, `os.rename` and the like; `2` is `subprocess`,
`os.system`, `requests`, `httpx`, `aiohttp`, `urllib` or `socket`, when the file
imports it; `3` is the path rule.

**Detector limits.** Every report prints this table; each row is pinned by a
test.

| What it looks at             | Can miss                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Can report by mistake                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SDK calls                    | a wrapper that re-exports `generateText` under another name, or a package with its own (`ai-sdk-ollama`); a direct SDK client that cannot be traced (the file is named above); a method taken off a client by destructuring; `require` of those SDKs other than in a `const` at the top of a file, and dynamic `import()` (named above); calls of an AI package without rules, and agents, images and speech from `ai` (the file is named above); an AI package that is on no list; tools and an output cap in options the script cannot read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | a tool list passed in from elsewhere counts as given, even when it is empty at run time; an output written at the call counts, even when a spread after it replaces it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Provider                     | factories created in another file and passed in, or built in an `if` block or by a helper (reported `dynamic`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | a `baseURL` env name outside the fixed list (reported `unknown`, never `local`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Raw HTTP                     | in a parsed file that also builds a model client: a host held in a `const` and called elsewhere                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | a non-model service on the same path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Agent CLI                    | a command in one string (`exec("claude -p …")`), or with its name or arguments in a value that the code does not write out (a setting, what a file holds): the file is then named under "What I could not see" when it, or a file that it imports, writes the name of an agent; outside TypeScript and JavaScript that is so for each name that is not set to a text; in a shell script, more than 200 characters between the command and its prompt flag; in a file that starts nothing, a command that ends with its prompt flag in a list with other commands (`[["git", "diff"], ["claude", "-p"]]`), also when another file starts them; no miss, but slow: 8,000 command lists in one file take about 9 s                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | output read through events, in another function or not at all gives `?`; a list by itself, a list of agent commands only, or a call, with such words, that runs nothing; one command for each call, also when it may start one of several agents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| MCP tools                    | a handler built at run time, a default export, and a map that is not written out in the same file give `?`, and so do arguments read after a check whose answer goes to a function (`assert(ok)`) or a loop condition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | another method or export with the same name may be read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Prompts                      | prompt files outside the fixed globs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | a markdown file with `name` frontmatter that is not a prompt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Safeguards                   | a limit around all options at once, in a callback, or in a caller more than three functions away; a retry more than three functions away from the call; `?` for retries or budgets under other names; for a call that something else may run again: the function around it calls itself, is given to a function that is not known to run it once, or is called again in a `catch` or a loop, or a name, an option or a decorator says `retry`, `backoff` or `attempts`; for a retry that runs once (`retries: 0`, `i < 1`), that a condition on the error or an option beside counts and delays (`shouldRetry`) may end, or whose function may keep the failure inside or end it (`AbortError`); for a repair option that is a flag, that gives nothing back or that is not read; for a cut by hand (`slice`, `substring`, `splice`, `Math.min`, a condition on the length), also of a small part beside the text (`id.slice(0, 8)`) (a condition on the length counts only as `if (doc.length > 8000) throw …` (or `return`) before the call, for a text that is sent as it is, with a number that is written in the code), for a function of a package that gets the text, for a listed count after the call, for a caller that limits other data or cuts this input by hand (`ask(doc.slice(0, MAX))`), for a function that gets the input when the code may stop by what it says (`if (!isShort(doc)) return`, `assertShort(doc)`), for the parts that a function made of it (`for (const part of split(doc))`), for a limit beside a raw value or a system text that is not written in the code, for a limited list that is changed or given to a function, for a limit in a function of the project, for a listed name of the project that does not surely cut (`truncate` that only trims, or whose limit is not given), and for a loop that need not run the call again (over data, or left at the first failure) or an answer or a stream that the retry does not wait for | a listed name of a package that does not actually bound the input, or run its callback again; a length that is more than the model can read (`doc.length > 900000`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Answer checks                | a check inside a function of a package whose name says that it saves, sends or shows (`db.save(data)`); `?` for a `.parse` whose schema is not traced to zod or valibot (ajv, yup and joi, a schema from a `require` other than in a `const` at the top of a file, a parameter without a type), for a schema that may take anything (`z.any()`, `jsonSchema(…)` without `validate`), for one whose `validate` never says no (`success: true` on every way), for a `json_schema` format of OpenAI without `strict: true` (also where an address leads to a server that keeps to the schema without it), for a check by hand (`Array.isArray`, `instanceof`, `isValid(data)`, `vector.length !== 1536`), for an answer given to another function of a package, for a function of the project between the answer and its check, for a raw answer that is also saved, returned or given to a function, for a failed check that is only logged, for a raw answer used after a check that runs only when there is one (`if (data) S.parse(data)`), and for an answer kept in a property                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | a field that the schema does not name, read from the raw answer after the check; a schema that says little (`z.object({})`, `z.array(z.any())`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Context size                 | prompts, agent commands and MCP tools are not checked: their call options are not read; an embedding made with `fetch` gives `?`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | none: the check is not required there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Small-model class            | small models outside the fixed patterns, a model that is passed in without a default or held in a `let`, a setting without a default in the code, and a model that a method of another object gives (`models.get("fast")`) or a file that is no code names: the checks for small models are then not asked for; `?` where the name of a small model is written but is not known to be the id that is used: given to a function of the project or given back by it, given to a package that no `package.json` lists, in a condition, as the default of a parameter, or behind a setting (`MODEL ?? "gpt-4o-mini"`); `?` too for a model at an address that the code does not tell (`createOllama({ baseURL: settings.url })`), unless only its maker runs it (`gpt-5`), and so for a client that comes in as a parameter (`client: OpenAI`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | a large model whose id contains a listed word; a key that a package of another repository takes, read as the id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Stack discovery              | extensions outside the fixed lists (for example `.ipynb`), and scripts with no extension: neither read nor named                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | a file sharing a listed extension with another language (for example a `.fs` shader)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Provider hosts               | other providers' hosts; a host built from parts or read from settings at run time; in a file with SDK calls, a raw call to a bare address that is local, of the same provider or held in a base-URL name (taken as the client's address); a host without a path in a plain list, or under a path that starts like none of its own (`/docs`), in a file that has no path to call: taken for a list of hosts or a page; `?` for an address that goes to code that is not followed, when a listed call may get it there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | a host in a setting, or alone in a message, that no code calls; outside TypeScript and JavaScript also one in a list that a call makes (`Set.of("api.openai.com")`) or that a function is asked about (`host.endswith("api.openai.com")`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| SDK rules                    | calls of an AI package without rules (the file is named above); an AI package that is on no list; an SDK imported only in another file (a client passed in, a C# global `using`); an SDK that no file imports and that only a manifest with another name lists (`requirements/prod.txt`, `Directory.Packages.props`, `libs.versions.toml`); a Ruby or Elixir call without parentheses                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | another object's method with the same name in a file that imports the SDK; in Elixir, a module `OpenAI` of the project that is in another file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Comment and string skipping  | code inside an interpolated string; code between a `/*` in a string that spans lines and the next `*/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | a call or host written inside a heredoc, or a string that spans lines without a multi-line delimiter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Tests in other languages     | application code under a `test`, `tests` or `spec` folder                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | tests inside a source file (Rust `#[cfg(test)]`) or named another way                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Checks in other languages    | a test that reaches the running program only through a file whose name and code do not show that it is for tests (the missing gate shows as absent); `make`, `rake` and other test tools, a container, a mark or a setting that may leave the test out, a condition or a way out before the call, a test that gives only an empty value with which the code may end before the call, or only written texts that are too short, too long or have too few words for it, a mark for a newer system (`@available`) in an Xcode project without `Package.swift`, and a nested project that the outer one does not list give `?`, and so does a test that comes to the call only through a function that is handed to a library (`mux.HandleFunc("/ask", s.Handle)`), a shared example of RSpec in a file of its own, a method on a value of an interface or of a type that the code does not say, an object from a container, or a method that a class gets from the one above it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | a setting that leaves tests out from outside the repository (a Maven parent or a Gradle plugin from a registry); a test that gives only a text too short to come to the call, when the limit comes from settings, a constructor, a field or the test itself (`reply("Hello", 100)`), when the length is joined by "and" with something that the code does not decide (`!force && len(text) < 100`), when it is asked for each line in a loop or inside `takeIf { … }?.let`, `also { … }`, `then(fn …)`, a Dart pattern `String(length: < 10)` or a `match` over a pair, or when the text comes from `@CsvSource`, a data provider, `%w[…]`, a module attribute or a field of the test; a function of a library that ends a test before the call without a failure and whose name does not say so (in Go only one that hands something back and gets no name of a setting: `db := pgtest.New(t)`) |
| Evals in other languages     | an eval without an eval word or a known eval tool in its path, code or settings (the missing eval shows as absent); one that only `evaluation`, `evaluate` or `evaluator` in its path, or the name of a tool in its code, shows to be one gives `?`, and so does one that asks for the call in a way that is not followed, as for tests; a test that asks the real model (it reads a key, takes its client from the settings of whoever runs it or hands the code no client at all) gives `?` with its name; in Python an answer that goes only to a call of a library whose name does not say that it judges gives `?`; in Scala only words and comparisons show that an eval judges its answers; an eval that ends its program when an answer cannot be parsed and then only shows what it read gives `?`, and so does one that asks inside a form that is not followed (Kotlin `with(answer) { … }`, Java `supplyAsync(() -> ask())`, Java `toMap` and Kotlin `associate` with the call inside, a text such as `$"{ask()}"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | a program of the product with `eval` or `evals` in its path that waits for no requests; an eval that a mark such as `@Disabled` or `t.Skip` switches off; a stand-in for the client that comes from a function with a variable text, a function handed over by its name (`Ask: canned`), a C# container (`AddSingleton<I, Canned>()`), or a loop or a table; an eval that only looks whether there is an answer, when it does so through a method of the object that holds the answer (`Result::isFilled`), a table of check functions or a pattern from another file, or when it only looks whether one part of the answer is empty (`answer.city == ""`)                                                                                                                                                                                                                                       |
| Calls in other languages     | a size limit, a check of the answer or a second try that the code around the call does not name: one for a whole web server, in a base class or in a database model (`ticket.body` of a value without a type), and one in a caller that is a template, a notebook, code in another language or a file named as an eval (the missing control shows as absent); a type, a helper or a mark (`@guarded`) from another file gives `?`, and so do right forms that are not known: a call or an answer in one branch that is checked after it, a field with a default that is tested later, `json_schema` without `strict: true` and without a check in the code, `for … else: raise`, a handler written as a lambda, an answer that goes to a function of another file (second try), and a prompt that is set outside the function or cut by a width such as `%.500s` (limit)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | a size limit that is larger than what the model can read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Keys and model ids           | code that names a provider key or model id and reaches the model some other way                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | none: neither is a place by itself                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Prompt checks elsewhere      | a check in another language that names neither the prompt's file nor its folder, and lists files outside the fixed ways (a shell `find`, a library); a folder built from parts in a variable; shell code in a workflow step; a script whose program is built or downloaded into a folder other than `dist`, `build`, `out` and the like (the script counts as not there); `?` for an eval that names only the folder, and for a `.sh` file behind a program that may not run it (`docker`, `ssh`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | a string, program or test that names the folder for another reason gives `?`; a common file name used elsewhere, or a script that runs in a package, can tick                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Tests and evals              | an eval in TypeScript or JavaScript without a word for evals in the name of its file, its folder or its script, when it hands its answers to a package that is not known as a judge or asks what it is given (`npm run smoke`): the missing eval shows as absent; an eval in TypeScript, JavaScript or Python that checks only a yes or no under a general name (`answer.result`) gives `?`, because that name is taken for the whole answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | a way out in the code of the app before the call on a condition that the scan cannot read (`if (await isOff()) return`), when the test only says what both ways give; an eval that only prints its answers after a look at their length, and so never fails; an eval in TypeScript, JavaScript or Python that only looks whether there is an answer, when it does so in a way that is not known: a text schema of a library other than zod and pydantic, the words of a rarer assertion library, an answer that a class keeps in `this`, in a map, under a computed key or in a `namedtuple`, a scorer that is a class (in Python one that works in another method than `__call__`), a scorer of `weave`, and scorers that are taken from a list in a loop                                                                                                                                       |
| Judges                       | a judge whose script key has neither `eval` nor `audit`; a model chosen at run time without a `chosenAtRun` record; a judge in a file that the app imports too, or that has the name of a file the app imports by a path alias without `paths` in a `tsconfig.json` beside a `package.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | a `chosenAtRun` record whose judge now runs on another model: the script cannot see which one ran                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| CI gate                      | CI other than GitHub Actions is named, not read: a CI file or step that is not read gives `?` for every parsed file and prompt; a step that may run the test but need not (a condition, a lost failure, another path or flag, `make test`, `nx test`) gives `?` for that file; a runner outside the fixed list whose command and script say nothing of tests (`npm run ci` with `uvu`), and a test that starts the code through a package script, a bundle with another name (`dist/index.js`) or, outside the test, an alias import without `paths` in a `tsconfig.json` beside a `package.json` show as absent; a trigger only for a base branch other than `main`, `master`, `develop`, `dev` or `trunk` gives `?`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | what the settings of a runner start (`globalSetup`, a plugin) is not read: it may leave the test out; `**` without quotes, which many shells read as one folder; a `branches` filter with `main`, `master`, `develop`, `dev` or `trunk` counts for every pull request; another file with the name of a bundle or of such an alias import gives `?`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Python tests and CI          | a test that starts the code in another process without naming its module or file, or through an installed package that loads it (the missing gate shows as absent); a step or an option outside the fixed lists (`pytest --lf`, `tox`, `manage.py test --tag`), `PYTEST_ADDOPTS` in a workflow, an import by name, a module found in two places, a Django address from `url(…)` or from a router of Django REST framework, a `TEST_RUNNER` in the settings of Django, `manage.py` in a folder that is no package, or a test class that neither names a `TestCase` in its first line nor begins with `Test` gives `?`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | a way out before the call that hangs on something other than an empty value, the length of a written text, a setting, a refused request or an early error; a function of a library that skips the test and whose name does not say so (`kit.setup()`); a method of the same name on an object whose class is not written; `python_functions` or `python_classes` in the settings, which may leave a test out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Damage a wrong answer can do | one level of importers, so an `index.ts` that re-exports hides the real caller; Python reads the call's own file only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | an importer that acts, but not on the answer; a type imported without the word `type`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The same, in Python          | network or file libraries outside the fixed list (for example an SDK that writes); an `open` whose mode is held in a variable; effects in another file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | an import that is never used; an `open("a")` of another object in a file that imports `pathlib`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Controls

A control counts for a place only through a path or symbol join, never by being
somewhere in the repository. A control that joins nothing (for example a CodeQL
workflow) is listed with no place and never counts as coverage. A TypeScript or
JavaScript test, eval or judge file that stops with the words `Not written yet`
(`throw new Error('Not written yet')`) counts as not there: a recipe of "What to
build" puts such a line where a person still has to write something
(`not-written.ts`). When the file also has a test that is written, only the test
with that line is left out; with the line outside the tests (in a helper, a
`beforeEach`), what the file covers is `?`. Only a line that always stops counts
so (`throw new Error(…)`, `expect.fail(…)`): the same words under a condition
(`if (!text) throw new Error('Not written yet')`), in a `catch`, in a comment or
in another text change nothing.

| Check      | Present for a place in code when                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | For a prompt                                                                                                                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CL-TYPE`  | structured output or an embedding with a schema key, or a `.parse`/`.safeParse` of a schema built with zod (in the project, or the type of a parameter) or valibot that gets the call's whole result in the same function or a callback written in it (the whole file for a top-level call), always runs and comes before every other use of the result but a log, an error or a test for emptiness; an MCP server when every function that takes the tool arguments gives them whole to such a check before it reads them (followed through the files it imports); the check may also be `.parseAsync`/`.safeParseAsync`, and it counts only where bad data cannot pass it: a promise needs `await`, a `catch` must not go on, and one that does not throw needs a test of its answer; `JSON.parse` checks no shape, and any other `parse` is no proof                                                                                                                                                                                                                                                 | a `validate*`, `lint*` or `check*` script whose text (one alias level, plus the `.sh` files it calls) names the prompt's folder                                                                                                                                                                                           |
| `CL-TEST`  | a test file with a test that surely runs reaches the place's file through relative imports, `import` or `require` with a written path, an alias of a `tsconfig.json` or the name of a package of the repository, mocks no file on the way, and is not left out by the settings of its own test tool (in Python, a test that [surely runs and comes to the call](#python-tests-and-gates))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                                                                                                                                                                                         |
| `CL-GATE`  | a `.ai/hooks/*.json` hook whose `diffContains` glob matches the file and whose `action` is not `require-human-approve`; or the place has `CL-TEST` and a `pull_request` workflow step surely runs one of its tests: with a test runner (`jest`, `vitest`, `mocha`, `ava`, `node --test`, `playwright test`, `react-scripts test`, `bun test`, `deno test`) in a folder above the test that names no other tests and has no settings that may leave this one out, itself or through `.sh` files and the scripts of the package it runs in: the nearest `package.json`, the one it selects (`--filter`, `-w`, `-C`, `cd`) or each one with that script (`-r`, `--workspaces`, `turbo run`); a script that the package does not have runs nothing; for Python, `pytest` or `python -m unittest` instead (the latter only when every test is a `TestCase` in a `test*.py` file, every test folder has an `__init__.py` and there is no `conftest.py`), in a step that always runs, can fail the workflow and runs at the root or in a folder above the file; neither language's runner counts for the other | a `pull_request` workflow step runs that `CL-TYPE` script                                                                                                                                                                                                                                                                 |
| `CL-EVAL`  | a file that a script for evals runs surely runs something that it imports and that leads to the call; the script's key has the word `eval` or `evals` (`eval:local`, `test:eval`, `eval-summary`), and it runs the file with `node`, `tsx`, `ts-node`, `vite-node`, `bun`, `deno` or the like, or as a test that it names (`jest evals`; for `node --test` and `mocha` any file, `evals/*.eval.ts`) or that the settings after `--config` name, or with `evalite` (every `*.eval.ts`), itself or through other scripts and `.sh` files; a way through a file that the eval mocks does not count, nor does a call whose model it replaces, and a place inside such a file itself gets none                                                                                                                                                                                                                                                                                                                                                                                                               | the strings of an eval entry file (its own, joined when they follow each other in one call, or of a `const` it imports by name from a file here) name the prompt's folder and, as a whole part of a path, its file name with or without `.md`; one that names only the folder gives `?`, a path to another prompt nothing |
| `CL-JUDGE` | the judge rule below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                         |
| `CL-HUMAN` | a hook with `require-human-approve` whose `diffContains` glob matches the file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                                                                                                                                                                                                                                                                                                                         |

### Python tests and gates

`python-imports.ts` follows Python imports from the repository root, `src/` and
each folder with a `pyproject.toml` or `setup.py` (and its `src/`). A test
(`test_*.py`, `*_test.py`, and `tests.py` when a runner takes it, as
`manage.py test` of Django does) also reaches each `conftest.py` in its folder
and above.

Such a file proves something only when a test in it surely runs
(`python-proofs.ts`): a `def test…` that stands in the file itself, in a `Test…`
class without an `__init__` or in a `TestCase`. These prove nothing and leave
`CL-TEST` and `CL-GATE` unknown:

- a test with a skip, `xfail` or `expectedFailure`, on itself, its class, a base
  class or the file (`pytestmark`), also under a condition or with a name of its
  own (`needs_key = pytest.mark.skipif(…)`);
- a test whose fixtures, set-up, helpers or hooks in `conftest.py` may skip;
- a test that loads a helper, a `conftest.py` or an `__init__.py` of the tests
  that may skip at its top (`pytest.importorskip("numpy")`);
- an `async` test where nothing names `asyncio`, `anyio` or `trio`;
- a test that a `conftest.py` leaves out: by a mark (a hook that asks for it) or
  by its file (`collect_ignore`);
- a test that the settings in its folder or above may leave out
  (`python-settings.ts`): `-m`, `-k`, `--ignore`, `--ignore-glob` or
  `--deselect` in `addopts`, and `testpaths`, `norecursedirs` or `python_files`
  in `pytest.ini`, `pyproject.toml`, `setup.cfg` or `tox.ini`. Of a question
  only `not a and not b` and `not (a or b)` are read; any other may leave out
  each test;
- a test that puts something else in the place of the AI code
  (`python-mocks.ts`), itself or through a fixture, a decorator or a helper:
  `patch` in all its forms, `mocker.patch`, `monkeypatch.setattr`,
  `Asker.ask = fake`, `sys.modules`, `dependency_overrides`. The code between
  the test and the call counts as AI code too. A client, a library or any other
  function in the place of the real one takes no proof away.

A test that counts must also surely come to the call (`python-ways.ts`). An
import alone is no proof. The way is followed by name from the test to the
function with the call: through helpers, set-up, fixtures, classes, a table, a
route that a test client asks for (`client.post("/ask")`, also through the
`urls.py` files of Django) or a command that a runner starts. These leave
`CL-TEST` and `CL-GATE` unknown:

- a way out above the call, in the test or in a function on the way: `return`,
  `raise`, `sys.exit`, `pytest.skip()`, a `break` or `continue` in the same
  loop;
- a condition around the call that the test does not decide itself: an `if` with
  the call on one branch only, an `except`, `key and ask()`. A call on every
  branch counts;
- another line before the call in a `with pytest.raises(…)`;
- a value with which the code ends before the call: an empty text, `None`, a
  text with too few signs or words (`if len(text) < 60: return text`), a request
  without its field, a setting that switches the AI code off;
- a test that wants no AI call (`create.assert_not_called()`);
- a function that is only named, compared or looked at (`callable(ask)`), a
  class that is only made or stands in a type, another function of the same
  file, a stand-in (`Mock(spec=Asker)`).

An eval has to come to the call in the same way, and to judge the answer: one
that only prints or stores it is no proof. It may stop with an error first
(`sys.exit("no key")`, `raise`), as that is no silent pass, and it may have a
skip mark with a condition, as a person starts it with a key. One that is always
skipped, or calls `pytest.skip()` above the call, is no proof.

In an eval the model itself must answer. A test may replace the client, but an
eval that replaces what the code on its way to the call calls (the client, a
method or the module of the SDK), or that has `fake`, `mock` or `stub` in a name
there, is no proof. It may set another model, prompt or key.

`raise NotImplementedError("Not written yet")` marks a part that a person still
has to write (`python-open.ts`). A test or an eval that comes to such a line,
also in a helper, a fixture or a set-up that it uses, proves nothing: the
written ones beside it count. A file with nothing but open cases counts as not
there.

A Python call's missing `CL-GATE` is **absent**, and so a ranked gap, only when
all of this holds:

- every import in the files a test reaches was placed: none by name
  (`importlib.import_module`, `__import__`), none to a module found in two
  places;
- every Python test was read;
- nothing else may lead a test to the file: a string or a setting
  (`pyproject.toml`, `pytest.ini`, …) that names a module, a doctest run, a
  package whose folder has another name, or a file that only may hold tests (a
  `tests.py` that no runner takes);
- all CI is GitHub Actions, and every step of a `pull_request` workflow is on a
  fixed list of understood commands and actions. `make`, `tox`, `nox`, a script,
  another action or a reusable workflow is not. When a test does reach the file,
  a step that runs Python tests in another folder, under an `if` or with
  `continue-on-error` also leaves it unknown.

When a test does reach the file, the gate is **present** only when a step surely
runs Python tests and fails with them: `pytest` or `python manage.py test` as a
plain command on its own line, or in the `&&` list that ends the step. Inside a
group, a condition, a loop or a function, after `set +e`, before `||` or a pipe,
in a shell without `-e` (as on Windows runners), or in a job that needs one that
may be skipped, it stays unknown.

The step also has to run a test that comes to the call. Its words are read as
`addopts` is, together with the settings, also in a package script that it runs
(`npm test`) and behind `uv run`, `poetry run` or `python -m`: `-k`, `-m`,
`--ignore`, `--deselect`, a path (`pytest tests/unit`, `test_a.py::TestA`), the
folder of the step and a `cd` before it. For `unittest` these are `-s`, `-p` and
the names of modules, classes and tests. `python manage.py test` is read in the
same way, with its labels; an option such as `--tag` or `--testrunner` leaves
the gate unknown. A path in a command goes before `testpaths`: a test that a
workflow names by its path counts also outside of those folders. An option that
is not on the list, or one with a variable (`pytest $ARGS`), leaves the gate
unknown; the options that a `conftest.py` adds are known.

Otherwise it is unknown (`?`). Its evals and judges follow the
[rules for other languages](#checks-in-other-languages), and `CL-TYPE` and the
LR7 checks are read from
[the code around the call](#the-code-around-a-call-in-other-languages). When one
of them is unknown, the priority stays a lower bound (`≥`).

`CL-CAPABILITY` has no detector in v1: permission rules live in user settings
and tier ceilings are prose. The report lists it under "what I could not see".

### The judge rule

A place in code in a file that a script with the word `eval` or `evals` in its
key runs is a **judge**, and so is a model's address in a helper file that only
those entry files import. An `audit` may be a part of the product, so a file
that only such a script runs is a judge when a calibration record names it as
its `judgeFile`; without one it may be a judge (see below). A judge counts as
`CL-JUDGE` for a place only when all of these hold:

1. `<root>/.ai/judge-calibration.json` parses and has a record whose `judgeFile`
   is the judge's file and whose `guards` list the place's file:
   `{ "version": 1, "records": [{ "judgeFile", "modelId", "labelsFile", "measuredAt", "guards": [...] }] }`.
2. That record's `modelId` equals the model id written in the judge's code. When
   the model is chosen at run time (a flag, an env value, a local model), the
   code names none: then the newest record with `"chosenAtRun": true` counts,
   and its `modelId` is the model that was measured. Without such a record the
   judge is "model id not pinned in code" and earns no control.
3. The script computes TPR and TNR from `labelsFile`, a JSONL file of
   `{ "id": string, "human": boolean, "judge": boolean }` rows for at least 3
   answers that a person marked good and 3 marked bad. Each id counts once, and
   as wrong when the judge was wrong about it in one of its rows. The record
   holds no rates, so they cannot be typed in. A row may also have `"run"` (1
   for the first time the judge was asked, 2 for the second) and
   `"heldOut": true` for an answer that nobody tunes the judge on. Files without
   them stay valid.
4. TPR and TNR add up to more than 1. A guess gives 1, and so does a judge that
   always says yes (TPR 1, TNR 0): that proves nothing. Held-out answers do not
   count in these two rates. They get their own when 3 good and 3 bad ones are
   held out, and then those must add up to more than 1 as well. When every
   answer is held out, they are the only rates.

Otherwise the judge gives no control. The checks section has one P15 row per
judge: its computed TPR and TNR, the false rejects (1 - TPR) and false accepts
(1 - TNR) in percent, the rates on held-out answers, and for ids with more than
one row the share for which the judge said the same each time. It has the words
"That proves nothing" when rates are no better than guessing, or says why there
are none (`model id not pinned in code`,
`uncalibrated for <model id> (records exist for: …)`, or a labels file that is
unreadable or has too few answers: then the row says how many good and bad ones
are missing). A place missing from the record's `guards` simply gets no control.
P21 flags a judge that uses the same literal model id as a place it judges; for
a judge that takes its model at run time, the id in its record counts. A judge
never counts as `CL-GATE`. A place in a file that looks like an eval
(`evals/judge.ts`, a file that a script for evals only may run), or in a helper
in the folder of one that only such files import, or in a file that an `audit`
script runs, may be a judge as well, unless the app imports the file: its
`CL-EVAL`, `CL-JUDGE` and `CL-GATE` are unknown. The `CL-JUDGE` of a place is
also unknown when a record guards its file and the `judgeFile` is there, but no
script surely runs it or no call to a model was found in it.

### Sources

| Source                                                                         | Read from (target root)                                          | Adds                                                                                                                               |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `security-audit`, `technical-debt-auditor`, `clean-code`, `product-strategist` | latest `.tls/output/<skill>/<YYYY-MM-DD>/findings.json`          | findings joined to the places of the same file                                                                                     |
| `ai-impact-baseline`                                                           | latest `.tls/output/ai-impact-baseline/<YYYY-MM-DD>/report.json` | one repo-level `aiImpact` node: no file join, no priority change ("correlation, not causation")                                    |
| retro ledger                                                                   | `.dev-team/retro/entries/*.json`                                 | `retroEntries` joined by `target` or `evidence[].path`; only `id`, `target`, `evidence[].path`, `status` are read, never free text |

A findings file is parsed with the shared `findingsFileSchema`. A missing one is
`not-run`, with the command to run (`/tls:security-audit`,
`/tls:audit-tech-debt`, `/tls:clean-code-audit`,
`/tls:strategy-target-evaluation`, `node scripts/ai-impact-baseline.mjs`, or
`./.ai/rtk-run run ai-impact-baseline` where that script is absent); a file that
does not parse is `invalid` and is not used (for ai-impact: no `aiImpact` node).
No retro folder is `not-enabled`; invalid entries make it `partial`.

## Requirements and scoring

The **requirements** of a place are its required checks plus, when LR7 applies,
its LR7 checks. Only `active` checks are required; a `proposed` or `retired` one
is listed next to the place as unvetted and never counts against it (so
`CL-CAPABILITY` counts only once the owner activates it).

| Place                                             | Required checks                            |
| ------------------------------------------------- | ------------------------------------------ |
| `structured-output`, `embedding`                  | `CL-TYPE`                                  |
| `tool-use`, `agent-cli`, `mcp-tool-surface`       | `CL-TYPE`, `CL-GATE`, `CL-CAPABILITY`      |
| `text-generation`                                 | `CL-EVAL`, `CL-JUDGE`                      |
| `prompt`                                          | `CL-TYPE`, `CL-EVAL`                       |
| any kind that could do damage (`blast` 1 or more) | adds `CL-TYPE`, `CL-GATE`, `CL-CAPABILITY` |
| LR7 applies                                       | adds `CL-TYPE`                             |

A [judge](#the-judge-rule) (a call inside an eval script) is the check itself,
so it needs no `CL-EVAL`, no `CL-JUDGE` and no `CL-GATE` of its own, also when
it writes its labels to a file.

**LR7** applies to a place on a `local` model, a `dynamic` one with a local
candidate, or a literal `modelId` that looks small: it contains `haiku`, `nano`
or `flash-lite`, has `mini` as a whole dash-separated part, or has a size tag of
14b or less (`llama3.1:8b`, `gemma3:4b`). When such a name is written in the
`model` option but is not known to be the id that is used (given to a function
of the project or to a package that no `package.json` lists, in a condition, or
behind a setting: `process.env.MODEL ?? 'gpt-4o-mini'`), the LR7 checks that are
not met are unknown (`?`), and so is `CL-TYPE` when only LR7 asks for it; the
notes name the file to open. The LR7 checks are `LR7-context-budget` (met by
`hasContextBudget`), `LR7-retry` (structured or tool output only; met by
`hasRetry`) and `LR7-schema-tools` (met unless one call has both a schema and
tools). Only the four classes whose call options are read (`text-generation`,
`structured-output`, `tool-use`, `embedding`) get these checks; a prompt, an
agent command and an MCP tool surface still need `CL-TYPE`. In other languages
the three checks have
[rules of their own](#the-code-around-a-call-in-other-languages).

Each unmet requirement is a **gap** with a fixed `failureMode` (what was looked
for and not found, and what may happen; the script sees no harm),
`cheapestControl` (the title of its [solution](#what-to-build)) and effort (`S`,
`M`, `L`) from `gap-text.ts`; a gap in a check that is not fixed code
(`CL-JUDGE`) also carries a one-line `whyNotDeterministic`. Gaps with the same
folder, kind of place and requirement form one **entry**, because one fix closes
them; skills with a folder each (`<folder>/<name>/SKILL.md`) count as one
folder. Entries are ranked by their highest priority, then by the number of
places. A check is met only by a control of the same id: a test does not stand
in for a type.

- `exposure` = the sum of the joined findings' severity weights: critical 4,
  high 3, medium 2, low 1, info 0.
- `recurrence` = the number of joined retro entries.
- `coverage` = met requirements ÷ requirements (1 with none).
- `priority = (1 + blast) × (1 + exposure) × (1 + recurrence) × (1 − coverage)`.
  The 1 keeps a call that can damage nothing above zero; a prompt counts as
  `blast` 0 here, because its `blast` is only the modes it lists.

When a findings source is `invalid` or `not-run`, or the retro ledger is
`partial`, that input is counted as 0; a requirement the script cannot see is
counted as met (`control:<rung>`, `lr7:<check>`), and damage that cannot be seen
as what the path gives (`blast`). If it could raise the priority, the priority
is a **lower bound**, printed `≥ n`, never as a bare number; `graph.json` lists
the unknown inputs (`exposure:<source>`, `recurrence:retro` and those above); a
priority with coverage 1 and nothing unknown cannot rise, so it is exact. Gaps
are ranked by priority, then place id, then the order of the list of checks (LR7
checks last). The weights and tables are a proposal, changed only by a reviewed
code change.

## What to build

`solutions.ts` has a recipe for a missing check: the files to add or change with
their code, the file and line of the place itself, and when it is done.
`show <place>` prints them for one place: for each gap (`missing`), and for each
check that could not be told, in case it is not there. `solutions.test.ts` puts
each recipe into a small repository with that gap and scans it again: the check
has to be found then, and "could not tell" is not enough. Where the developer
has to write a part, such as the fields of a schema, the check in a new test,
the cases of an eval or a run of the judge, the pasted files alone leave the gap
open. A new test or eval closes it only when its line `Not written yet` is gone.
A recipe never replaces a model call: it gives a function and says which part of
the developer's own call to change. The tests also check the types of the
TypeScript that goes to the place itself, with its helper, and load the
JavaScript with Node. The code is for TypeScript and JavaScript. A `.js` file
may use `import` or `require`, so there a helper is a `.cjs` file, which both
can load, and the recipe gives both forms of an import. In TypeScript the recipe
says when an import needs the ending `.js`. A starting test for a `.js` or
`.cjs` file ends in `.test.js`, which every runner finds, or in `.test.mjs` when
the recipe also gives the runner. A path with a quote, a backslash, a line
break, the start of a workflow expression or a sign that does not show gets no
code in any language, because it could turn into code of its own. A command
names a folder only when its name has nothing but letters and digits of any
language and `_ . / @ -`; for any other the recipe says what to add by hand. In
another language there is no test and no eval when the path of the file, its
solution, its project or the folder of its tests has any other sign, and in ours
a file with a `#`, a `?` or a `%`, which no import can name, gets no eval, and
no test either when that sign is in its own name.

The first lines of a new test or eval say what you need to know before you start
(`toFinish` in `kits/kit.ts`). A test asks no real model: give the function a
stand-in, or a small server that always sends the same answer. An eval asks the
real model through your own function, so call only the part that asks, not the
part that saves or sends something. Nothing can start a call that is in `main`
or outside of any function: move it to a function that returns the answer first.
A text that only a person reads needs no check of its shape and no second try.
The scan cannot see who reads it, so the report goes on saying that it could not
tell.

The languages below have their own in `kits/`: a starting test, an eval, the
answer check, the input limit and the second try, with the import names, folders
and commands of the project. The input limit is a function for the same file,
which only the text of the call goes through. The second try is a loop that the
call moves into as it is. A recipe names each package it needs, with the version
it was tried with. In Java and Kotlin it also names the engine without which the
JUnit 4 tests of a project stop running beside JUnit 5, unless the project files
show that there are none. What a language has no code for is told in steps, as a
comment in that language, and an eval also gets its cases file,
`evals/<name>.json`, which is the same everywhere (`language-solutions.ts`). A
test or an eval that always stops with the words `Not written yet`
(`raise NotImplementedError("Not written yet")`, `panic("Not written yet")`)
counts as not there in these languages too (`not-written.ts`): taking the
comment mark off the other lines is not enough. Whether the line is under a
condition is told by the lines above it with less space before them. The same
words in a comment or in a text of the program itself change nothing.

| Language | Test tool      | Told in steps                                                                                                                |
| -------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Python   | pytest         | the test and the eval when a name in the path of the file has a dot                                                          |
| Go       | `go test`      | the eval for `package main` or without `go.mod`; the test when the package is unknown                                        |
| Java     | JUnit          | the test and the eval when the file is not in `src/main`, or when the pom names its test folder in a way the kit cannot read |
| Kotlin   | JUnit, in Java | as for Java                                                                                                                  |
| C#       | xUnit          | the test and the eval when the `.csproj` is not found or the code is in no class                                             |
| PHP      | PHPUnit        | -                                                                                                                            |
| Ruby     | RSpec          | -                                                                                                                            |
| Rust     | `cargo test`   | the test and the eval of code in a program (`src/main.rs`, `src/bin/`), in a crate with no library, or without `Cargo.toml`  |

Once the call of a Go or Rust program is in a package or library of its own,
scan again: the report then has the code.

The judge is the same TypeScript program for every language, because it only
reads your answers from a file. It needs Node and a `package.json` with its
script, also in a project that had none. Then its check gets a ✓ for a call in
any language. A judge in your own language works too, but the report cannot
prove it, and takes it for one more call with checks of its own.

### The names of your project

The code is written for the project that holds the place: with its folders,
packages, classes and test command. For that `project-files.ts` reads a few
files each time you use `run`, `merge` or `show`:

- every `package.json`;
- for each language in the table above in which your code uses AI, its project
  files: `pyproject.toml`, `setup.py`, `requirements.txt` or `Pipfile`;
  `go.mod`; `pom.xml` or the Gradle files; the solution and the `.csproj`;
  `composer.json`; `Gemfile`, `gems.rb` or a `.gemspec`; `Cargo.toml` and
  `src/lib.rs`;
- in those languages also the code file of the place, for its package or class.

Four kinds of files stay closed: one with a name for secrets, such as
`secrets.versions.toml`; one that git ignores, by the lists named under
[Model passes](#model-passes-full-mode); one of more than 1 MB; and a link. The
recipe then says in words what depends on such a file, such as the folder in
which a job has to run. The files are read as they are now, so after a change to
your project `show` can print other code than an older report.

A `package.json` that git ignores counts for the checks no more than for the
code: only you have that file, so no pull request can run its scripts. The
report names it under "What I could not see". In a folder that is no git
repository every `package.json` counts for both.

In TypeScript and JavaScript the pull request job runs in the folder of the
package that holds the file, whose name is written in quotes, and a package
without a `test` script gets one. When that script runs only other tests, as in
`node --test tests/`, or `mocha`, which looks only in `./test/` when nothing
names a folder, the new test says in its first line to put it there. What a
script runs is read by `test-runs.ts`, as for the gate. In a project that uses
Next.js, a new file for a place under `pages/` says that it has to stand outside
that folder, where every file becomes a page. In the other languages the job
runs in the folder of the project. When no project file is found, the job says
what to look up.

The report has each recipe once, with all the places it is for and the code for
the first of them. `same-code.ts` compares the code that was written for each
place: two places share a recipe only when their code is the same but for their
own names, such as a path or a class. In doubt they do not. A place whose
project has other tools gets a recipe of its own, with a number behind the title
where nothing else tells the two apart. To see the code for a place that is not
the first one, run `show <place> --max-bytes 20000`: the usual 8000 bytes can be
too few for a place with several missing checks. `show` then leaves out code and
says so under `truncated`.

### What each recipe does

A recipe also depends on how the model is called. The check of a stream waits
for its whole answer, and says what to do in a function that gives the stream
on. The report does not see a check there, so it goes on saying the same: that
it is missing, or that it could not tell. The retry waits for the whole answer
too, for a stream that nobody reads while it comes: what a reader has seen
cannot be asked again. It asks once more after every failure, also when only the
request failed, for a list of errors could leave out a bad answer. The check of
a call that is asked again stands inside the callback of the retry, and both
recipes say so. For a tool call in `streamText` the recipe repairs that one call
with a second one, which has its own limit and retry, and for a tool call in a
stream of another SDK it says in words what to do.

The limit of an input names the system text of the call too: one that is not
written in the code may be of any length, so with a limit on the input alone the
report says that it could not tell.

An eval has the name of the whole path of its file, with `--` between the parts:
`src/chat/index.ts` gives `src--chat--index`. When a sign of the path has to go,
such as the first dot of `.claude/` or the brackets of `[id]`, a short hash of
the path follows, so two files never share an eval. The same hash stands in the
name for a prompt and for code in another language, because `client.py` can
stand beside `client.ts`. Only files that differ in nothing but their ending,
such as `chat.ts` and `chat.tsx`, do. On a disk that ignores letter case, as on
most Macs and on Windows, `Chat.tsx` and `chat.ts` in one folder share them too.
In another language a test has such a name too, because most of them stop when
two tests have one name: the class for `src/ask.php` is `SrcAsk6dec709dTest`.
The hash is that of the path from the top of the repository, because two
projects in it can have the same folders. The pull request job is in
`ai-checks.yml`. The first line of each new file, and of each list a person
fills in, says to keep the file when it exists and to add to it.

| Missing              | Place          | What to build                                                                         |
| -------------------- | -------------- | ------------------------------------------------------------------------------------- |
| `CL-TYPE`            | Tool arguments | Check the tool arguments with a schema                                                |
| `CL-TYPE`            | Model call     | Check the answer, the tool call or the vector with a schema before using it           |
| `CL-TYPE`            | Agent command  | Check what the command printed                                                        |
| `CL-TYPE`            | Prompt file    | Check the prompt files with a script                                                  |
| `CL-GATE`            | Prompt file    | Run the prompt check on every pull request                                            |
| `CL-GATE`            | Code           | Test this file on every pull request                                                  |
| `CL-EVAL`            | Prompt file    | Add an eval script whose entry file names this prompt file and checks reference cases |
| `CL-EVAL`            | Model call     | Add an eval for this call                                                             |
| `CL-JUDGE`           | Model call     | Measure a judge against answers a person has marked                                   |
| `LR7-context-budget` | Model call     | Refuse an input the model cannot read whole                                           |
| `LR7-retry`          | Model call     | Ask again once when the answer does not fit                                           |
| `LR7-schema-tools`   | Model call     | Use tools in one call and ask for the shape in a second                               |

## The report and the caps

`report.md` is rendered from `graph.json` by a fixed template. What comes from
your repository (a path, an id, an error about a file) stands in code marks
there, so it opens no link and loads no picture. In it, the characters `<`, `>`,
the backtick, a line break and each character that is not seen, such as one that
turns the text around, are written as `\u003c` and the like, so that the name of
a folder cannot change the page; `show` and `summary` give the name as it is.
Its first line counts the places that use AI: "AI is used in n places: a need an
eval, b need a harness check, and at c a check could not be told." One place can
be in more than one of these groups, so a, b and c can add up to more than n.
When they do, the next line says so. Then **What to build first** has at most
ten entries of three lines each. The first line of an entry says whether the
places need an eval or a harness check, and gives the folder, the number of
places, the priority and the effort. The second says what goes wrong and links
to the first place; up to two more places, or handlers a detector found
unchecked, follow, and the rest is counted. A path without a folder is in the
folder of the entry. The third line is the fix, a link to its recipe. A line
below says how many entries and gaps are shown of how many; `graph.json` lists
every gap. A last line explains `≥` and names, once for the whole report, the
audits whose findings are not there. With no gap, the report says so, and how
many places have a check that could not be told.

A file that uses AI in a way no rule reads (a package without rules, a client
that could not be traced, a call the rules do not know) is no place in these
numbers, and the report never looks clean beside it. `unreadAi` in `graph.json`
lists each such file once, with the packages it imports or the calls it makes.
When no other place was found, the first line of the report says how many files
there are and names the first three, and **What to build first** says that
nothing was checked. When places were found too, a second line counts the files.
Both link to **What I could not see**, which names every one.

A manifest that lists an AI package is in `unreadAi` too, with `isListed: true`,
when no code is known to use the package (`listed-packages.ts`): the call may be
on a client that comes in without a type (`private $client`), so its file has no
import. Read are the manifests of the stack table: `package.json`, `deno.json`,
`requirements.txt`, `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile`,
`go.mod` (without `// indirect`), `Cargo.toml`, `pom.xml`, `build.gradle`,
`.csproj`, `Gemfile`, `composer.json`, `Package.swift`, `pubspec.yaml` and
`mix.exs`, for the packages in `stack/ai-rules.ts`. A use anywhere in the
repository counts, one in a test does not. The first lines of the report name
the first three manifests with these packages, also when places were found:
either nothing uses the package, or the script cannot see where.

A missing eval (`CL-EVAL`, `CL-JUDGE`) is one of these entries only when a
finding or a retro entry points at its place, so harness checks come first. The
line below the entries says how many gaps are evals to add, and links to their
own list.

Then come:

1. **Stack**: when and in which mode the report was made, and a table of each
   discovered language with its files, manifests and how it is read, then what
   the script can and cannot do in each language that is not parsed.
2. **Evals to add**, only when there is something to list: **every** place that
   lacks an eval and is not ranked above, one row each, then every place whose
   eval was not proven, with the file to open. Nothing here is folded into a
   count.
3. **Could not tell**, only when there is something to list: every other check
   that may be there but was not proven, in one row per check, folder and kind
   of place, with the number of places and one file to open. That file is the
   one most of the places share in the `notes` of `graph.json`; without a note
   it is the place itself. These rows and the not proven evals add up to the
   unknown checks of the graph.
4. **How to build each one**: every recipe of [What to build](#what-to-build)
   that this repository needs, once, with all its places, the code for the first
   one and when it is done. The entries, the evals and the unknown checks link
   to it. Recipes with one title have the kind of place or the language behind
   it, and a number (`version 2`) when that is the same too.
5. **Where AI is used**: one row per folder and kind of place, with the number
   of places, the checks they have, need, and could not be told, each with its
   number of places.
6. **What the names mean**: each safety check with its code and one sentence,
   and each kind of place with its code.
7. **Every place, check by check**: one row per place with its checks, grouped
   by what does the checking (code, a model, a person; ✓ there, ✗ missing, ?
   could not tell), its checks for small models, the checks that are not
   required yet and its priority, with what is unknown about that place only.
   The first cell is the id that `show` takes.
8. **Judges**: each model that scores answers, and how well it is known to agree
   with a person (P15, P21).
9. **What I could not see**: what the script knows that it missed, each language
   not parsed again (from `couldNotSee`), known CI files other than GitHub
   Actions (named, not read), sources with their status and command or file, the
   ai-impact line and the known limits of the script. P16–P18 are listed there
   as not computed in v1.

`summary` and `show` are byte-capped for a model's context: N bytes is at most N
tokens on any tokenizer. When the JSON is too big, whole lists are cut from the
end in a fixed order and each cut is recorded in `truncated`. `summary` cuts
`couldNotSee`, then `checks`, then the lowest-priority gaps, then the last
entries of `top`; `sources`, `notChecked` and the counts always stay:
`notChecked` has the number of files whose use of AI no rule reads, manifests
with an unused AI package included, and the first three of them, and the counts
are `gapCount`, `entryCount` and `evalsToAdd`, the gaps that are in no entry.
`show` cuts `retroEntries`, `findings`, `controls`, `checks`, `notes`,
`solutions`, then `gaps`: the code to build without its gap helps nobody. The
skill asks for 20,000 bytes only in the step before a build, which needs the
`solutions`; the check of the first entries takes the default of 8,000.

### Why a file is no proof

"Evals to add" and "Could not tell" name a file to open. When the script knows
what speaks against that file, it says so in brackets (in `graph.json`, behind
the name: `<file>: <reason>`):

| Reason                                                      | What to look at                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| its model is faked                                          | the test or eval puts something in the place of the model, so it says nothing about real answers |
| a name in it says that its model may be faked               | the same, but only a name such as `FakeClient` says so                                           |
| it only shows or keeps its answers                          | it prints or saves the answers; nothing in it can fail on a wrong one                            |
| it only looks whether there is an answer                    | `assert answer`, `len(answer) > 0`: any answer passes; add a case whose right answer you know    |
| it has no cases, or their file was not found                | it goes over a list or a file that is empty or not there                                         |
| nothing was found that runs it                              | no program start, no test and no command leads to it                                             |
| a part of it is switched off                                | for example an `xdescribe` in Ruby                                                               |
| it may end before the model is asked                        | the test gives only what the code may turn down first, such as an empty text                     |
| it is perhaps no eval                                       | code of the product, or code that waits for requests, with a word such as `eval` in its name     |
| it may ask the real model, but is perhaps no eval           | a test without a stand-in for the model: an eval when it checks known cases                      |
| it was not seen to ask the real model and judge its answers | Python: one of the two is missing, or may not run                                                |

Without a reason the script could not read the way from that file to the place.

## Model passes (full mode)

The rules can be wrong. So in full mode a model reads the code around one place
of each of the first entries, at most five places, and says whether the gap is
real; it rewords nothing. `summary` lists them under `modelChecks` when the run
was in full mode. With an empty list there is nothing to check: skip this step,
because `merge` exits 2 with no pass files. Per place:

1. `pass-prompt <id>` writes the exact prompt to `passes/<slug>.prompt.txt`:
   fixed instructions, the finding (the file, the line, what is missing, why it
   matters and which functions the script read) and the code around it (40 lines
   on each side, at most 4000 bytes, also when one line is longer). Nothing else
   from `graph.json` goes into it. The code stands between two marker lines with
   a hash of that code, so nothing in it can end the block, and the prompt says
   that it is data and not an instruction. No code is shown, and the prompt says
   why, when the file is named like one that holds secrets (`.env*`, `*.key` and
   the like), when it is a link, or when git ignores it. For that the script
   reads the `.gitignore` files, `.git/info/exclude` and `~/.config/git/ignore`
   itself, without looking at letter case: `SECRETS.ts` in a list also hides
   `secrets.ts`. It does not read a list that `core.excludesFile` in your git
   settings names, nor one under your own `XDG_CONFIG_HOME`. If you use one of
   those, put the file in the project's own `.gitignore`, or run without full
   mode (`--model-class small`). In the code that is shown, `…` stands for each
   string of six characters or more behind a name such as `password`, `dbpass`,
   `apiKey` or `authorization`, on the same line, on the next one or in a list
   that starts there, and for a value without quotes there. It also stands for
   each key of a known form, the name and password in front of the `@` of an
   address, each run of 16 or more letters and digits that looks random, and
   each line of a private key. What only reads a secret stays, such as
   `process.env.API_KEY`, and so does the other code around it, with these
   exceptions: behind such a name a value without quotes that holds a digit or a
   sign goes too, also when it is a variable, a type or a sum
   (`apiKey = oauth2Client`, `maxTokens: 4096*2`); a commit hash looks like a
   random run; and in a YAML, TOML or INI file the rest of the line goes.

   This is a help, not a promise. What still shows:

   - a value shorter than six characters, unless a flag such as `--token` is in
     front of it;
   - a short key that nothing names (`new Client('…')`, `jwt.verify(t, '…')`,
     `mytool -p …`), and now and then a long one that happens to look like
     words;
   - an ID in the form of a UUID that nothing names;
   - one that stands before its name (`'…' === password`), two lines or more
     below it (`name: API_KEY`, a comment, `value: …`), or in a map over several
     lines (`passwords = {`, then `prod: '…'`);
   - one behind a name with no `=` or `:` (`ENV KEY …`, `.netrc`, an XML tag);
   - in code, one without quotes that is all letters or all digits or holds a
     `(`, and the part of one that comes after a `&`, a `;` or a `,` (a YAML,
     TOML or INI file has no variables, so there all of it is blanked).

   So keep secrets out of your code.

2. A model answers it as a **plain completion with no tools** and the answer is
   saved as `<slug>.answer.txt`. `ollama run <model> < <prompt> > <answer>` has
   no tool interface, so it proves this (LR5); on any other host the report says
   the script cannot see whether tools were used.
3. `pass-wrap <id>` turns the answer into `<slug>.json`, adding `schemaVersion`,
   `touchpointId` and the prompt's SHA-256. The script adds those, overriding
   any the model wrote; an answer that is not one JSON object is kept as is, so
   `merge` rejects it.

The answer is `{"verdict": "...", "quote": "..."}`. `false` means that a line of
the code does the check itself, `true` that the code shows the place and no line
does the check, and `unsure` that these lines do not decide it. `true` and
`false` need a `quote`: one line of 10–200 characters copied from the code the
prompt shows.

`merge` checks each pass: the shape above and no other field; no HTML comment
marker in the quote; the quote stands in the lines the prompt shows, `…`
included; the file name and the SHA-256 match the script's prompt, so a changed
file needs a new `pass-prompt`; the place is one of the first places. The first
invalid result for a file fails the merge (exit 1, nothing merged, counted in
`passes/attempts.json`); a second invalid result drops that file. A file of an
earlier run that day, for a place this run does not ask about, is removed at
once and listed apart from those refused twice. When another file still fails,
no report is written, so `attempts.json` keeps the names of the removed files
until one is. Each valid verdict stands in `report.md` right under its entry,
with the one file and line it checked; what the model wrote is between
`<!-- model:<place> -->` and `<!-- /model -->`. "Model checks (full mode)",
further down, says what the verdicts mean and which answers were left out. They
are advice: the entries, their order and their priorities are those of the
script-only report. On `false`, look at the quoted line before you build
anything.

## Local models

| Rule | How eval-harness meets it                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LR1  | The skill targets `local`, `api` and `subscription` with `minModelClass: small`, so `plan_pipeline` offers it to a small local model.                                                                                                                                                                                   |
| LR2  | The CLI and every module it imports load no model SDK, network module or `child_process`; a test checks it with an import walk, a tripwire run and, where Node supports `--permission` with `--allow-net`, a permission-model run.                                                                                      |
| LR3  | The mode comes from `--model-class`, else `LOCAL_MODEL_CLASS` from the environment, the stack's `.env`, then `~/.tech-lead-stack/.env`: `small` is `script-only`; `mid`, `large`, blank or unset is `full`; any other value exits 2. Script-only runs no model pass and refuses `pass-prompt`, `pass-wrap` and `merge`. |
| LR4  | `summary` and `show` are byte-capped JSON; a pass prompt is fixed text, one finding and at most 4000 bytes of its code; at most five passes run.                                                                                                                                                                        |
| LR5  | The script writes each prompt, binds the answer to it by SHA-256, validates it with a strict schema and allows one retry.                                                                                                                                                                                               |
| LR6  | A judge counts only with a calibration record for its model id (literal, or `chosenAtRun`) that guards the place's file, and labels for at least 3 different good and 3 different bad answers from which TPR and TNR are computed and add up to more than 1; a same-model judge is reported.                            |
| LR7  | Places on local, possibly local or small models need `CL-TYPE` and the LR7 checks above.                                                                                                                                                                                                                                |
| LR8  | On a local model, no repository content leaves the machine: the scripts make no network call, and the passes go to the model you run.                                                                                                                                                                                   |

## How it works

```mermaid
flowchart LR
  read["1. Read the project"] --> find["2. Find each place<br/>that uses AI"]
  find --> around["3. Look at the call<br/>and the code around it"]
  read --> proof["4. Look at tests, evals<br/>and pull request checks"]
  find --> proof
  find --> other["5. The same for languages<br/>that are not parsed"]
  audits["6. What the audits<br/>and the retro found"] --> joined
  around --> joined["7. Join, score and rank"]
  proof --> joined
  other --> joined
  joined --> json[("graph.json")]
  json --> recipes["8. Write the code<br/>for each missing check"]
  read --> recipes
  recipes --> report["9. report.md"]
  json --> report
  json --> show["10. summary, show"]
  recipes --> show
  show --> model["11. Full mode only: a model<br/>looks at up to five entries"]
  model --> report
```

The files of each step:

| Step                                    | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Read the project                     | `walk.ts`, `read-sources.ts`, `read-capped.ts`, `parse-problem.ts`, `repo-meta.ts`, `git-ignored.ts`, `globs.ts`, `ast.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2. Find each place that uses AI         | `inventory.ts`, `detect-sdk-calls.ts`, `detect-direct-calls.ts`, `detect-other.ts`, `detect-prompts.ts`, `detect-rules.ts`, `detect-signals.ts`, `trace-client.ts`, `classify-provider.ts`, `small-models.ts`, `options.ts`, `lex.ts`, `unread-packages.ts`, `named-hosts.ts`, `class-fields.ts`, `address-uses.ts`, `written-values.ts`, `agent-clis.ts`, `agent-commands.ts`, `agent-names.ts`, `given-clients.ts`, `listed-packages.ts`                                                                                                                                                                                                                                                                                                |
| 3. The call and the code around it      | `detect-safeguards.ts`, `input-limits.ts`, `hand-cuts.ts`, `second-tries.ts`, `result-uses.ts`, `checks.ts`, `schemas.ts`, `may-check.ts`, `callees.ts`, `variables.ts`, `mcp-arguments.ts`, `blast.ts`, `python-blast.ts`, `sure-cuts.ts`, `sure-retries.ts`, `goes-round.ts`, `callers.ts`, `length-guards.ts`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 4. Tests, evals and pull request checks | `collect-controls.ts`, `detect-controls.ts`, `detect-gates.ts`, `import-graph.ts`, `package-scripts.ts`, `shell-commands.ts`, `test-files.ts`, `test-names.ts`, `test-mocks.ts`, `test-runs.ts`, `test-settings.ts`, `eval-runs.ts`, `eval-reach.ts`, `judge-calibration.ts`, `not-written.ts`, `prompt-evidence.ts`, `prompt-names.ts`, `note.ts`, `sure-uses.ts`, `way-to-call.ts`, `routes.ts`, `empty-cases.ts`, `tests-taken.ts`, `answer-ends.ts`, `weak-answers.ts`, `kept-answers.ts`, `checked-answers.ts`, `wanted-answers.ts`, `written-answers.ts`, `given-values.ts`, `ways-out.ts`, `not-asked.ts`, `own-questions.ts`, `path-uses.ts`, `runner-setups.ts`, `skip-helpers.ts`, `test-switches.ts`; for Python `python-*.ts` |
| 5. Languages that are not parsed        | `language-*.ts`, `flow-verdicts.ts`, `dotnet-marks.ts`, `ruby-blocks.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 6. Audits and retro                     | `sources.ts`, `retro-entries.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 7. Join, score and rank                 | `run-harness.ts`, `graph.ts`, `graph-joins.ts`, `graph-schema.ts`, `inventory-schema.ts`, `required-controls.ts`, `scoring.ts`, `gap-text.ts`, `source-text.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 8. The code for each missing check      | `solutions.ts`, `language-solutions.ts`, `project-files.ts`, `test-paths.ts`, `same-code.ts`, `kits/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 9. The report                           | `report.ts`, `gap-groups.ts`, `build-steps.ts`, `plain-names.ts`, `printable.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 10. `summary` and `show`                | `views.ts`, `cap.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 11. Full mode                           | `model-class.ts`, `model-pass.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

`run-harness.ts` runs the left side for `run`;
[`packages/core/scripts/eval-harness.ts`](../packages/core/scripts/eval-harness.ts)
is the CLI. The library is
[`packages/core/src/lib/eval-harness/`](../packages/core/src/lib/eval-harness).
The stack table and walk live in the shared
[`packages/core/src/lib/stack/`](../packages/core/src/lib/stack), which the MCP
`discover_stack` tool and `reflexion-loop` also use. The inventory and
`graph.json` carry the stack and the number of code files read. The inventory is
at schema version 4 and `graph.json` at 6. A `graph.json` of another version is
not converted: `summary`, `show` and the full-mode commands exit 2 and ask you
to run `eval-harness run` again.

`graph.json` and the report hold names from your project (files, functions,
classes, packages, scripts, models) and short pieces of your code, at most 120
characters each, that name a model or a command. In such a piece `…` stands for
the text of what may be a secret, by the rules under
[Model passes](#model-passes-full-mode). A file that does not parse is named
with "not JSON", or for YAML the error's code and line; no part of the file is
copied.

## First run on this repo (2026-12-15)

`main` at `523e411`, `--now 2026-12-15T21:00:00Z`. The full `report.md` is in
the E5 pull request (the file is gitignored).

**Sources.** All five are `ok`. The four audits' `findings.json` files pass
`npm run validate:findings`: security-audit 35 findings, technical-debt-auditor
23, clean-code 31, product-strategist 19. ai-impact-baseline is `ok` but says
"sample insufficient": the first AI-assisted commit is so early that each window
is 4 days. The retro ledger is `not-enabled`. 24 distinct findings of the 108
join 18 places through 49 links; the other 84 are on files that do not use AI,
and stay out of the graph by design.

**Places.** 95: 68 prompts (skill files), 9 text-generation, 8
structured-output, 4 agent CLIs, 3 tool-use, 2 embeddings, 1 MCP tool surface.
By locality: 89 dynamic, 4 cloud, 2 local. 20 have provider `unknown`.

**Top gaps in the MCP server, of 234 in all** (none is a lower bound: every
findings source was `ok`):

| #    | Place                                                       | Check                           | Priority |
| ---- | ----------------------------------------------------------- | ------------------------------- | -------- |
| 9–10 | `packages/core/src/mcp-server/handlers/codebase.ts#fetch:1` | `CL-TYPE`, `LR7-context-budget` | 10       |

All gaps by check: `LR7-context-budget` 84, `CL-EVAL` 72, `CL-TYPE` 36,
`CL-GATE` 24, `CL-JUDGE` 9, `LR7-retry` 9. The two local places (the embedding
`fetch` in `codebase.ts` and in
[`packages/core/scripts/build-index.ts`](../packages/core/scripts/build-index.ts))
meet `LR7-schema-tools` and miss `CL-TYPE` and `LR7-context-budget`;
`build-index.ts` also misses `CL-GATE`.

**Checks.** All five P15 checks are `not computed`: the judge's model id is not
pinned in code (the Aristotle eval and `reflexion-eval.ts`). There is no
`.ai/judge-calibration.json`, so no judge counts as `CL-JUDGE`.

**Model passes** on the top five places, with `ollama run` as documented:

| Model          | First try (5 passes) | `merge`          | Retry with `--hidethinking` | `merge`          |
| -------------- | -------------------- | ---------------- | --------------------------- | ---------------- |
| `gpt-oss:120b` | 34 s                 | exit 1, 5 failed | 36 s                        | exit 0, 5 merged |
| `gemma4:31b`   | 123 s                | exit 1, 5 failed | 139 s                       | exit 0, 5 merged |

Both are thinking models: `ollama run` wrote `Thinking...` before the JSON, so
every first answer was not one JSON object and `merge` rejected it. The one
retry (LR5) passed. For these two models, add `--hidethinking` to the documented
command.

**Determinism and script-only mode.** Two `--model-class small` runs with the
same `--now` gave byte-identical `graph.json` and `report.md` (`cmp`), and that
mode refused `pass-prompt` and `merge` with exit 2. The full-mode report differs
only in its mode line and the model-wording block.

**What it could not see:** the retro ledger, `CL-CAPABILITY`, retries under
names outside the fixed forms, per-file AI authorship, and P16–P18.

**The three hypotheses** from the design's section 6.6:

- _Plan sizing has no checker_: **confirmed for plans, not for results**. The
  rule has moved (`planning-expert.md` now says at most 24 changed files per PR
  batch, 45 for wide-but-shallow work). No check runs on a plan before work
  starts; the retro adapter
  [`scripts/retro/adapters/plan.mjs`](../scripts/retro/adapters/plan.mjs) flags
  an overrun only afterwards. A plan file is not a place that uses AI, so this
  stays outside eval-harness.
- _Phase 0 is observable from the order of usage events_: **discarded**. Skill
  loads and some MCP tool calls are recorded, but not the agent host's file
  writes, so "`get_skills` before any write" cannot be ordered from it.
- _Does calibration record TPR and TNR separately?_ (P15): **no**. The evaluator
  calibration runs `reflexion:eval` on eight planted-defect plans and one clean
  plan (`DL-007`), and reports pass or fail per case, not rates.
