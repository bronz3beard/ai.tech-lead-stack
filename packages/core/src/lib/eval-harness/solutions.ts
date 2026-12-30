/**
 * What to build for a missing check: the files, their code, and when it is
 * done. `solutions.test.ts` puts each recipe into a small repository and scans
 * it, so a recipe that does not close its own gap fails there.
 */
import path from 'node:path';

import ts from 'typescript';

import { MODELS } from '../ai/constants';
import type { Touchpoint } from './inventory-schema';
import { MIN_OF_EACH_KIND } from './judge-calibration';
import {
  evalName,
  FOR_A_PERSON,
  isPlain,
  jsonFile,
  newFile,
  NO_CODE,
  toFinish,
  workflow,
} from './kits/kit';
import { languageFiles } from './language-solutions';
import { NOT_WRITTEN } from './not-written';
import { placeOf } from './prompt-names';
import { expandAlias, type Manifest } from './package-scripts';
import { withUnseen } from './printable';
import { isParsed } from './required-controls';
import { sourceText } from './source-text';
import { pathsWithout } from './test-paths';

export interface Solution {
  need: 'eval' | 'harness';
  title: string;
  /** A `path` that ends in `:<line>` is an existing file: its code says where
   * it goes. */
  files: { path: string; code: string }[];
  doneWhen: string;
}
/** The callee says whether a call streams, where that changes the recipe. */
type Place = Pick<Touchpoint, 'class' | 'file' | 'line'> &
  Partial<Pick<Touchpoint, 'callee'>>;
/** A solution for any place: only its files depend on the place. */
interface Recipe extends Omit<Solution, 'files'> {
  /** The manifests are those of the project; without them the files say what
   * depends on them. */
  files: (place: Place, manifests?: readonly Manifest[]) => Solution['files'];
}

// A schema with example fields would look like a check and be none, so in the
// next five recipes the check itself is a comment. With the comment off and the
// fields not named, it refuses every real answer.

const TOOL_ARGUMENTS = `// The first lines of every handler that gets tool arguments.
// First name the fields of this tool here:
const Arguments = z.object({ replaceWithYourFields: z.string() });
// Then take the comment off this check, and read only args.data from here on:
// const args = Arguments.safeParse(request.params.arguments);
// if (!args.success)
//   return { isError: true, content: [{ type: 'text', text: args.error.message }] };`;

/** Only the name of a call says that it streams; an option such as
 * `stream: true` does not reach a recipe. */
const isStream = ({ callee = '' }: Place) => /stream/i.test(callee);

const inRetry = (
  result: string
) => `// Is this call inside withRetry? Then the check stands in there too, and the callback
// returns "${result}": so a wrong one is asked again.
`;

/** For a function that has no whole answer to check. */
const givenOn = (
  instead: string
) => `// Does this function give the stream on without waiting for its end? Then leave this out,
// and ${instead}.
// The report does not see that, so it goes on saying the same about this check.
`;

/** The whole answer of a call: how a recipe names it, and the code that reads it. */
function answerOf(place: Place) {
  const { callee, class: cls } = place;
  const said = '"result" is what it returned';
  if (callee === 'streamObject')
    return { said, code: 'await result.object', mustBeRead: true };
  if (callee === 'streamText' && cls === 'structured-output')
    return { said, code: 'await result.output' };
  if (callee === 'streamText')
    return { said, code: 'JSON.parse(await result.text)' };
  const when = isStream(place)
    ? 'the whole answer, when the stream has ended'
    : 'the answer it returned';
  return { said: `"text" is ${when}`, code: 'JSON.parse(text)' };
}

function answerCheck(place: Place) {
  const { said, code, mustBeRead } = answerOf(place);
  const other = givenOn('check the whole answer where the stream is read');
  const asText =
    place.class === 'text-generation'
      ? `${FOR_A_PERSON.replace(/^/gm, '// ')}\n`
      : '';
  const read = `// This answer comes only when the stream has been read. Does nothing read it? Then first:
// for await (const _ of result.textStream);
`;
  return `${asText}${isStream(place) ? other : ''}// After the call, in the same function; ${said}.
${inRetry('answer')}// First name every field you use here:
const Answer = z.object({ replaceWithYourFields: z.string() });
// Then take the comment off this check, and use only "answer" from here on:
${mustBeRead ? read : ''}// const answer = Answer.parse(${code});`;
}

function toolCallCheck(place: Place) {
  const isAiSdk = place.callee === 'streamText';
  const isOther = isStream(place) && !isAiSdk;
  const other = givenOn(
    isAiSdk
      ? 'name the fields in the "inputSchema" of the tool, because the AI SDK runs no tool\n// whose input does not fit'
      : 'check the tool call where the stream is read, before the tool runs'
  );
  const what = isOther
    ? 'the whole answer, when the stream has ended'
    : 'what it returned';
  return `${isStream(place) ? other : ''}// After the call, in the same function; "result" is ${what}.
${isStream(place) ? '' : inRetry('args')}// First name the fields of the tool here:
const Arguments = z.object({ replaceWithYourFields: z.string() });
// Then take the comment off this check, and use only "args" from here on. Another SDK may
// have the tool call in another place, and its arguments as a text for JSON.parse.
// const toolCall = ${isAiSdk ? '(await result.toolCalls)' : 'result.toolCalls'}[0];
// const args = toolCall ? Arguments.parse(toolCall.input) : null;`;
}

const VECTOR = `// After the call, in the same function; "embedding" is the vector it returned.
// First put the size your model gives here, such as 1536:
const Vector = z.array(z.number()).length(0);
// Then take the comment off this check, and use only "vector" from here on:
// const vector = Vector.parse(embedding);
// or, for a list of vectors: const vectors = z.array(Vector).parse(embeddings);`;

// The place does not say how its command is run, so the lines for each way are here.
const AGENT_OUTPUT = `// After the command, in the same function; "run" is what it returned.
// First name every field you use here, and ask for this JSON and nothing else in the prompt:
const Answer = z.object({ replaceWithYourFields: z.string() });
// Then take the comment off the lines for your command, and use only "answer" from here on.
// spawnSync:
// if (run.status !== 0) throw new Error(\`The agent failed: \${run.error ?? run.stderr}\`);
// const answer = Answer.parse(JSON.parse(run.stdout.toString()));
// execFileSync or execSync, which stop by themselves when the command fails:
// const answer = Answer.parse(JSON.parse(run.toString()));
// await promisify(execFile)(...) or await execa(...), which stop in the same way:
// const answer = Answer.parse(JSON.parse(run.stdout));
// spawn, $ or a callback, which give the output in another way: wait until the command has
// ended with code 0, then check what it printed. The report cannot see that check, nor one
// after an await when the name of the agent is not in the call itself: there it goes on
// saying that it could not tell.`;

const CHECK_PROMPTS = `// Checks that every prompt starts with a name and a description, and reads no other YAML.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

// A text in quotes that has something in it, and ends.
const QUOTED =
  /^(?:"(?=[^"]*[^"\\s])(?:[^"\\\\]|\\\\.)*"|'(?=[^']*[^'\\s])(?:[^']|'')*')\\s*(?:#.*)?$/;
// What YAML reads as nothing, as true or false, or as a number.
const NO_TEXT =
  /^(?:null|~|true|false|[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[-+]?\\d+)?|0x[\\da-f]+|0o\\d+|[-+]?\\.inf|\\.nan|)$/i;

/** Whether YAML reads a value, its lines put in one, as a text that is not empty. */
function isText(value) {
  if (/^["']/.test(value)) return QUOTED.test(value);
  // A block has at least one line below its sign.
  if (/^[|>]/.test(value)) return /^[|>][-+\\d]* \\S/.test(value);
  const plain = value.replace(/(?:^| )#.*/, '');
  return !NO_TEXT.test(plain) && !/^[-?](?: |$)|^[[\\]{},&*!%@\`]|:(?: |$)/.test(plain);
}

let checked = 0;
let bad = 0;
for (const folder of process.argv.slice(2))
  for (const name of readdirSync(folder)) {
    // A skill is a folder with a SKILL.md. Its other pages are not prompts.
    const skill = \`\${folder}/\${name}/SKILL.md\`;
    const file = existsSync(skill) ? skill : \`\${folder}/\${name}\`;
    if (!file.endsWith('.md') || name === 'README.md') continue;
    checked += 1;
    const text = readFileSync(file, 'utf8').replace(/^\\uFEFF/, '').replaceAll('\\r\\n', '\\n');
    const head = /^---\\n([^]*?)\\n---/.exec(text)?.[1] ?? '';
    for (const key of ['name', 'description']) {
      // A value may start, or go on, in the indented lines below its key.
      const lines = new RegExp(\`^\${key}:(?=\\\\s)(.*(?:\\\\n(?:[ \\\\t].*)?)*)\`, 'm').exec(head)?.[1] ?? '';
      if (isText(lines.replace(/\\s+/g, ' ').trim())) continue;
      console.error(\`\${file}: \${key} is missing, or YAML reads no text there: put it in quotes\`);
      bad += 1;
    }
  }
if (checked === 0) console.error('No prompt was found: name their folder in package.json.');
process.exitCode = bad > 0 || checked === 0 ? 1 : 0;`;

/** A line for "scripts" in the `package.json` of a folder. */
const script = ({
  key,
  command,
  where = 'In "scripts"',
  folder = '',
}: {
  key: string;
  command: string;
  where?: string;
  folder?: string;
}) => ({
  path: path.posix.join(folder, 'package.json'),
  code: `// ${where}:\n${JSON.stringify(key)}: ${JSON.stringify(command)}`,
});

/** The name a file in `dir` imports `file` by. JavaScript run by Node needs the
 * ending; TypeScript leaves it out, because Jest and some bundlers find no
 * `.js` where there is a `.ts`. */
function importName({
  dir,
  file,
  ending = '',
}: {
  dir: string;
  file: string;
  ending?: string;
}) {
  const to = path.posix
    .relative(dir, file)
    .replace(/\.tsx?$/, ending)
    .replace(/\.([cm])ts$/, '.$1js');
  return to.startsWith('.') ? to : `./${to}`;
}

/** JavaScript that is written for `import` or for `require`: its package says
 * which, and in a `.cjs` file it is `require`. */
const isAnyModule = (file: string) => /\.c?js$/.test(file);

/** A line for `file` that imports `name`. The ending `.js` does not say which
 * kind of module it is, so there both forms are given; and a TypeScript file does
 * not say whether its project wants an ending. */
function importFor({
  file,
  name,
  from,
}: {
  file: string;
  name: string;
  from: string;
}) {
  const line = `import { ${name} } from '${from}';`;
  const required = `const { ${name} } = require('${from}');`;
  if (file.endsWith('.cjs')) return required;
  if (from.startsWith('.') && !/\.[cm]?js$/.test(from))
    return `${line}\n// If your imports end in .js or .ts, end this one in the same way.`;
  // A build turns `.mts` into `.mjs`; without one there is no `.mjs` to find.
  if (file.endsWith('.mts') && from.endsWith('.mjs'))
    return `${line}\n// Does node start this file itself, without a build? Then end this one in .mts.`;
  return file.endsWith('.js')
    ? `${line}\n// or, in a file that uses require: ${required}`
    : line;
}

/** The import is a comment, as the name in it is an example. The gap stays until
 * the line with `NOT_WRITTEN` is gone. */
const startingTest = ({
  file,
  from,
  isNode,
}: {
  file: string;
  from: string;
  isNode: boolean;
}) => `// 1. Import the function to test:
// ${importFor({ file, name: 'ask', from })}
${
  isNode
    ? "import { it } from 'node:test';"
    : "// With vitest, also: import { it } from 'vitest'; with node --test: from 'node:test'."
}

it('gives the right result with a fake model', async () => {
  // 2. Call it with a model that always gives the same answer, and check the result.
  throw new Error('${NOT_WRITTEN}');
});`;

const NPM = '"npm" is an example: use your own package manager.';
const UNKNOWN_PACKAGE = `The steps have to run where the package.json with your "test" script is. Is that not the
first folder? Add to both: working-directory: "<its folder>". No "test" script? Add one.`;

/** The package that holds `file`, by the nearest `package.json` above it. */
function packageOf(file: string, manifests: readonly Manifest[]) {
  const above = manifests.filter(
    ({ dir }) => dir === '' || file.startsWith(`${dir}/`)
  );
  const [own] = above.sort((a, b) => b.dir.length - a.dir.length);
  const test = own?.scripts.test ?? '';
  // What `npm init` writes stops with an error.
  const hasTest = test !== '' && !test.includes('no test specified');
  const usesNext = own?.packages?.includes('next') ?? false;
  return { folder: own?.dir ?? '', script: test, hasTest, usesNext };
}

/** The line that a new test starts with when the `test` script of its package
 * names other tests. */
function whereTestsAre(test: string, manifests: readonly Manifest[]) {
  const { folder, script } = packageOf(test, manifests);
  const command = expandAlias({ manifests, dir: folder, text: script });
  const file = path.posix.relative(folder, test);
  const paths = pathsWithout({ script: command, file });
  if (paths.length === 0) return '';
  // A sign in it that ends the line would end the comment.
  const named = paths
    .map((p) => `\`${withUnseen(sourceText(p, 120))}\``)
    .join(', ');
  // Its settings add to what the script names, and nobody has read them here.
  const others = /\bmocha\b/.test(command)
    ? ' and those that your mocha settings name'
    : '';
  return `// \`npm test\` runs only the tests in ${named}${others}: put this file there and correct its import.\n`;
}

const NOT_A_PAGE = `// Next.js makes a page of every file in its \`pages/\` folder: put this file outside it and correct its import.
`;
const isPage = (file: string, manifests: readonly Manifest[]) =>
  /(?:^|\/)pages\//.test(file) && packageOf(file, manifests).usesNext;

const ANY_MODULE = `// Node loads this file with import and with require. A bundler that reads only ES modules
// does not: there, end its name in .mjs, and write "export" for module.exports and
// "import" for require.
`;

/** Where the helper `name` of `file` goes: into its folder, and beside a `.js` or
 * `.cjs` file as a `.cjs` file, which both kinds of module can load. */
function helperPath(file: string, name: string) {
  const { dir, ext } = path.posix.parse(file);
  const ending = isAnyModule(file) ? '.cjs' : ext.replace('x', '');
  return path.posix.join(dir, name + ending);
}

/** A TypeScript helper for `file`, without its types when that is JavaScript, and
 * the line that imports it. */
function helperFor({
  file,
  name,
  code,
}: {
  file: string;
  name: string;
  code: string;
}) {
  const { dir, ext } = path.posix.parse(file);
  const helper = helperPath(file, name);
  const options = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
  };
  const js = ts.transpileModule(code, { compilerOptions: options }).outputText;
  const [, exported] = /^export (?:async )?function (\w+)/m.exec(code)!;
  const text = isAnyModule(file)
    ? `${ANY_MODULE}${js.replace(/^export /m, '')}\nmodule.exports = { ${exported} };\n`
    : js;
  const from = importName({ dir, file: helper });
  return {
    file: newFile(helper, ext.includes('ts') ? code : text),
    needs: `// Needs: ${importFor({ file, name: exported, from })}`,
  };
}

const FIT_TO_CONTEXT = `/** Throws when a text is over the limit, because a local model cuts it without
 * saying so. Never shortens it. */
export function fitToContext<T extends object | string>(input: T, maxTokens: number): T {
  // A list of texts, as for embeddings: the model reads each one by itself.
  const isTexts = Array.isArray(input) && input.every((i) => typeof i === 'string');
  for (const part of isTexts ? input : [input]) {
    const text = typeof part === 'string' ? part : JSON.stringify(part);
    // About 4 characters are one token in English; many other languages need more.
    const tokens = Math.ceil(text.length / 4);
    if (tokens > maxTokens)
      throw new Error(\`The input is about \${tokens} tokens; the limit is \${maxTokens}.\`);
  }
  return input;
}
`;

/** The developer's own call stays: every SDK names its input in another way, and
 * the call may stream, use tools or ask for a shape. */
const LIMIT_INPUT: Recipe = {
  need: 'harness',
  title: 'Refuse an input the model cannot read whole',
  files: ({ file, line }) => {
    const helper = helperFor({
      file,
      name: 'fit-to-context',
      code: FIT_TO_CONTEXT,
    });
    return [
      helper.file,
      {
        path: `${file}:${line}`,
        code: `${helper.needs}
// Keep your call as it is. Change only the value that holds its text, which may be called
// prompt, messages, input, contents, value or values:
//   prompt: fitToContext(prompt, 3000),
// Has it a system text that is not written in your code? Then limit that one too:
//   system: fitToContext(system, 500),
// 3000 is for a model that reads 4096 tokens. Take the context size yours runs with
// (Ollama: CONTEXT in "ollama ps") and leave room for the system text, the tools and the
// answer. It counts text only: with images, put it around the text.`,
      },
    ];
  },
  doneWhen:
    'An input over the limit fails with a message, and no call is made.',
};

const WITH_RETRY = `/** Asks once more after any failure, also when only the request failed: every step can
 * throw for a bad answer (the SDK, zod, JSON.parse), so no list of errors decides. */
export async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    return call();
  }
}
`;

const retryIn = ({
  place: { file, line },
  code,
  first = '',
}: {
  place: Place;
  code: string;
  first?: string;
}) => {
  const helper = helperFor({ file, name: 'with-retry', code: WITH_RETRY });
  const text = `${first}${helper.needs}\n${code}`;
  return [helper.file, { path: `${file}:${line}`, code: text }];
};

const retry = (files: Recipe['files']): Recipe => ({
  need: 'harness',
  title: 'Ask again once when the answer does not fit',
  files,
  doneWhen:
    'A fake model that answers badly once, then well, gives the good answer.',
});

const RETRY_ANSWER = `// Put your own call in here as it is, with the lines that read, parse or check its answer:
// this is where a bad one throws.
const answer = await withRetry(async () => {
  throw new Error('${NOT_WRITTEN}'); // your call goes here; then return its answer
});`;

const NOT_A_STREAM = `// For a call that does not stream: what a reader has seen cannot be asked again.
`;
/** What is left for an answer that is shown while it comes. */
const SECOND_CALL = `ask for a bad one again in a
// second call that does not stream. The report does not see that the second call belongs
// to this one, so it goes on saying the same about this check.`;

/** A stream reports a bad answer only to who waits for the end of it, so that
 * has to happen inside the callback. */
function retryAnswer(place: Place) {
  if (!isStream(place))
    return retryIn({ place, code: RETRY_ANSWER, first: NOT_A_STREAM });
  const { said, code, mustBeRead } = answerOf(place);
  const first = `// Only for an answer that nobody reads while it comes: what a reader has seen cannot be
// asked again. Else check the answer when the stream has ended, and ${SECOND_CALL}
`;
  const read = `
  // for await (const _ of result.textStream); // the answer comes when this has been read`;
  return retryIn({
    place,
    first,
    code: `// Put your own call in here as it is, and wait for its whole answer and check it in here too:
// only there a bad one throws.
const answer = await withRetry(async () => {
  throw new Error('${NOT_WRITTEN}'); // your call goes here
  // ${said}. Take the comment off:${mustBeRead ? read : ''}
  // return ${code};
});`,
  });
}

const RETRY_TOOL_CALL = `// Put your own call in here as it is. The second try runs the tools again: use it only
// when that does no harm.
const answer = await withRetry(async () => {
  throw new Error('${NOT_WRITTEN}'); // your call goes here; "result" is what it returned
  // Read its tool calls in here too: this is where a bad one throws. The AI SDK only
  // reports it, so with that one take the comment off these lines:
  // const bad = result.toolCalls.find((c) => c.invalid);
  // if (bad) throw bad.error;
  // return result;
  // Do you check their arguments with a schema? Do that in here too, and return them instead.
});`;

/** The code of the helper in `self`. It is a model call too, so it has the limit
 * and the retry of the other recipes. */
function repairToolCall(self: string) {
  const imported = (name: string, from: string) =>
    importFor({ file: self, name, from });
  const { dir } = path.posix.parse(self);
  const beside = (helper: string) =>
    importName({ dir, file: helperPath(self, helper) });
  return `${imported('generateText, NoSuchToolError, Output', 'ai')}
import type { LanguageModel, ToolCallRepairFunction, ToolSet } from 'ai';
${imported('fitToContext', beside('fit-to-context'))}
${imported('withRetry', beside('with-retry'))}

/** Asks the model for the right input of one bad tool call, before the stream hands that
 * call on. A call to a tool that does not exist stays as it is. */
export function repairWith(model: LanguageModel): ToolCallRepairFunction<ToolSet> {
  return async ({ toolCall, tools, error }) => {
    if (NoSuchToolError.isInstance(error)) return null;
    const { toolName, input } = toolCall;
    const prompt = \`Correct this input of the tool "\${toolName}":\\n\${input}\\n\\n\${error.message}\`;
    const { output } = await withRetry(() =>
      generateText({
        model,
        output: Output.object({ schema: tools[toolName].inputSchema }),
        // 3000 is for a model that reads 4096 tokens: put the limit of yours here.
        prompt: fitToContext(prompt, 3000),
      })
    );
    return { ...toolCall, input: JSON.stringify(output) };
  };
}
`;
}

const REPAIR_IN_STREAM = `// A stream cannot be asked again, because the reader has seen its first part. The AI SDK
// can repair the one bad tool call in it. Add this to the options of your call, with the
// model it uses:
//   repairToolCall: repairWith(model),
// An older version of the SDK calls it experimental_repairToolCall.`;

const STREAM_IN_WORDS = `// A stream cannot be asked again, because the reader has seen its first part, and this
// SDK has nothing that repairs a tool call in it. Does nobody read the text as it comes?
// Then make this call without streaming, and ask for this recipe again. Else check each
// tool call with a schema when the stream has ended, and ${SECOND_CALL}`;

/** How to ask again for a tool call. */
function retryToolCall(place: Place) {
  const { file, line, callee } = place;
  if (!isStream(place))
    return retryIn({ place, code: RETRY_TOOL_CALL, first: NOT_A_STREAM });
  const at = `${file}:${line}`;
  if (callee !== 'streamText') return [{ path: at, code: STREAM_IN_WORDS }];
  const name = 'repair-tool-call';
  const code = repairToolCall(helperPath(file, name));
  const repair = helperFor({ file, name, code });
  return [
    repair.file,
    helperFor({ file, name: 'fit-to-context', code: FIT_TO_CONTEXT }).file,
    helperFor({ file, name: 'with-retry', code: WITH_RETRY }).file,
    { path: at, code: `${repair.needs}\n${REPAIR_IN_STREAM}` },
  ];
}

const TWO_CALLS = `// 1. Keep your call and its tools, and take out only the option that asks for the shape. It
//    has to go on after a tool has run, to end with a text: "found" (in the AI SDK:
//    stopWhen: stepCountIs(5)).
// 2. Ask for the shape in a second call, without tools and with the same SDK. In the AI SDK:
// const { output } = await generateText({
//   model,
//   output: Output.object({ schema }),
//   prompt: \`Put this in the schema:\\n\\n\${found}\`,
// });`;

const PROMPT_CASES = `[
  {
    "id": "main-rule",
    "rule": "The rule of the prompt that this case tests",
    "input": "A short, realistic request with all the facts in it.",
    "must": ["a word the right answer has to hold"],
    "mustNot": ["a word only a wrong answer holds"],
    "good": "An answer with a word the right answer has to hold.",
    "bad": "An answer with a word only a wrong answer holds."
  }
]
`;

/** The prompt's file is in a comment, so the eval names it only when someone has
 * written the cases. The gap stays as in `startingTest`. */
const promptEval = (
  file: string,
  name: string
) => `// Run it with: npm run ${name}:eval -- <model id>
// Needs the "ai" package, and Node 22.18 or later to run a .mts file.
import { readFileSync } from 'node:fs';
import { generateText } from 'ai';

// First write your own cases in evals/${name}.json. Then name the prompt here and delete the
// line after it: ${file}
const PROMPT = '';
throw new Error('${NOT_WRITTEN}: write the cases, then name the prompt.');

// "vendor/model" goes through the AI Gateway (AI_GATEWAY_API_KEY). For your own key or a
// local model, use the provider's function instead, such as anthropic('<model id>').
const model = process.argv[2];
if (!model) throw new Error('Name the model that runs this prompt: npm run ${name}:eval -- <model id>');

type Case = { id: string; input: string; must: string[]; mustNot: string[]; good: string; bad: string };
const cases: Case[] = JSON.parse(readFileSync('evals/${name}.json', 'utf8'));
if (cases.length < 3)
  throw new Error('Write at least 3 cases: the main rule, a missing fact and a real failure.');

/** The text has every pattern in "must" and none of those in "mustNot". */
const passes = (c: Case, text: string) => {
  const has = (pattern: string) => new RegExp(pattern, 'i').test(text);
  return c.must.every(has) && !c.mustNot.some(has);
};
for (const c of cases)
  if (!passes(c, c.good) || passes(c, c.bad))
    throw new Error(\`\${c.id}: the checks do not tell good from bad\`);

let failed = 0;
for (const c of cases) {
  const { text } = await generateText({ model, system: readFileSync(PROMPT, 'utf8'), prompt: c.input });
  const ok = passes(c, text);
  console.log(ok ? 'PASS' : 'FAIL', c.id);
  if (!ok) failed += 1;
}
process.exitCode = failed > 0 ? 1 : 0;
`;

/** The import is a comment, and the gap stays, as in `startingTest`. */
const codeEval = (
  name: string,
  from: string
) => `// Run it with: npm run ${name}:eval

// 1. Import the function that makes the model call:
// import { ask } from '${from}';

// 2. Call it here with what it needs, and return its answer as text.
const answer = async (input: string): Promise<string> => {
  throw new Error(\`${NOT_WRITTEN}: nothing answers "\${input}"\`);
};

// 3. Write your own cases: the main rule, a missing fact and a real failure.
const cases = [
  { input: 'a known question', must: /known answer/i },
  { input: 'a question with a fact left out', must: /has to say/i },
  { input: 'one that failed before', must: /right answer/i },
];
let failed = 0;
for (const { input, must } of cases) {
  const ok = must.test(await answer(input));
  console.log(ok ? 'PASS' : 'FAIL', input);
  if (!ok) failed += 1;
}
process.exitCode = failed > 0 ? 1 : 0;
`;

/** A helper as part of a program: the same code, not in a file of its own. */
const inline = (code: string) => code.replace(/^export /m, '');

const judge = (name: string) => `// Run it with: npm run ${name}:eval
// With a key in ANTHROPIC_API_KEY it asks Claude, and you pay for each call. Without a key, name
// a model in Ollama ("ollama list" shows yours). That is free: npm run ${name}:eval -- <model>
// Needs the packages "ai", "zod", "@ai-sdk/anthropic" and "@ai-sdk/openai", and Node 22.18 or
// later.
import { readFileSync, writeFileSync } from 'node:fs';
import { anthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { generateText, Output } from 'ai';
import { z } from 'zod';

const local = process.argv[2];
if (local === '') throw new Error('The name of the model is empty.');
if (!local && !process.env.ANTHROPIC_API_KEY)
  throw new Error('Set ANTHROPIC_API_KEY, or name a model in Ollama: npm run ${name}:eval -- <model>');
const isLocal = Boolean(local);
const modelId = local || '${MODELS.CLAUDE}';
const ollama = createOpenAI({ baseURL: 'http://localhost:11434/v1', apiKey: 'ollama' });
const model = isLocal ? ollama.chat(modelId) : anthropic(modelId);
// 3000 is for a local model that reads 4096 tokens. Take the size yours runs with (CONTEXT in
// "ollama ps") and leave room for the answer.
const LIMIT = 3000;

${inline(FIT_TO_CONTEXT)}
${inline(WITH_RETRY)}
type Marked = { id: string; question: string; answer: string; human: boolean };
const marked: Marked[] = JSON.parse(readFileSync('evals/${name}-answers.json', 'utf8'));
const good = marked.filter((m) => m.human).length;
if (marked.length < 20 || good < ${MIN_OF_EACH_KIND} || marked.length - good < ${MIN_OF_EACH_KIND})
  throw new Error('First let a person mark at least 20 real answers: ${MIN_OF_EACH_KIND} or more good, ${MIN_OF_EACH_KIND} or more bad.');
if (new Set(marked.map((m) => m.id)).size < marked.length)
  throw new Error('Give each answer its own id: each id counts once.');

// A judge can change its mind, so it is asked about each answer three times: with a key, three
// paid calls for each answer. An answer it got wrong once counts as wrong.
const RUNS = 3;
const rows: string[] = [];
let agreed = 0;
let steady = 0;
for (const { id, question, answer, human } of marked) {
  // A model in Ollama does not see the shape below, so the text says what goes in it.
  const text = \`Judge the answer to the question. First say why in one sentence. Set "good" to true when the answer is right and leaves out nothing that the question asks for; a short answer can be good. Otherwise set it to false.\\n\\nQuestion:\\n\${question}\\n\\nAnswer:\\n\${answer}\`;
  const prompt = isLocal ? fitToContext(text, LIMIT) : text;
  const ask = async () => {
    const { output } = await generateText({
      model,
      // No long thinking on a local model.
      providerOptions: isLocal ? { openai: { reasoningEffort: 'none', forceReasoning: true } } : {},
      output: Output.object({ schema: z.object({ why: z.string(), good: z.boolean() }) }),
      prompt,
    });
    return output.good;
  };
  const said: boolean[] = [];
  for (let run = 1; run <= RUNS; run += 1) {
    const judged = await withRetry(ask);
    rows.push(JSON.stringify({ id, run, human, judge: judged }));
    said.push(judged);
  }
  if (said.every((good) => good === human)) agreed += 1;
  if (new Set(said).size === 1) steady += 1;
}
writeFileSync('evals/${name}-labels.jsonl', \`\${rows.join('\\n')}\\n\`);
const today = new Date().toISOString().slice(0, 10);
console.log(\`The judge agrees with the person on \${agreed} of \${marked.length}, and says the same in all \${RUNS} runs for \${steady}.\`);
console.log(\`In .ai/judge-calibration.json: Set modelId to \${modelId} and measuredAt to \${today}.\`);
`;

const MARKED_ANSWERS = `[
  { "id": "1", "question": "All that the model was asked, with its rules", "answer": "Its real answer as it came, one that a person calls good", "human": true },
  { "id": "2", "question": "All that the model was asked, with its rules", "answer": "Its real answer as it came, one that a person calls bad", "human": false }
]
`;

/** The date is no date and the labels are missing, so the record proves nothing
 * until the judge has run. */
const recordOf = ({
  guards,
  ...judge
}: {
  judgeFile: string;
  modelId: string;
  labelsFile: string;
  guards: string[];
}) =>
  JSON.stringify(
    {
      version: 1,
      records: [
        { ...judge, measuredAt: '<YYYY-MM-DD>', guards, chosenAtRun: true },
      ],
    },
    null,
    2
  );
const judgeRecord = (file: string, name: string) =>
  `// If this file exists, keep it and add only the record to its "records". A measurement holds
// for one model: the run prints the "modelId" and the day to put in. Take these three lines
// out: JSON has no comments.
${recordOf({
  judgeFile: `evals/${name}.mts`,
  modelId: MODELS.CLAUDE,
  labelsFile: `evals/${name}-labels.jsonl`,
  guards: [file],
})}`;

/** The judge only reads answers from a file, so one program does for every
 * language, and the report can prove it. */
const FOR_ANY_LANGUAGE = `// This judge is in TypeScript for a call in any language: it only reads your answers from a
// file. One in your own language works too, but the report cannot prove it, and takes it for
// one more call that needs a test, an eval and a judge.
`;

/** A recipe that is a check with zod at the place itself. */
const checkAtPlace = ({
  title,
  code,
  doneWhen,
}: {
  title: string;
  code: (place: Place) => string;
  doneWhen: string;
}): Recipe => ({
  need: 'harness',
  title,
  files: (place) => {
    const { file, line } = place;
    const needs = importFor({ file, name: 'z', from: 'zod' });
    return [
      { path: `${file}:${line}`, code: `// Needs: ${needs}\n${code(place)}` },
    ];
  },
  doneWhen,
});

const checkAnswer = checkAtPlace({
  title: 'Check the answer with a schema before using it',
  code: answerCheck,
  doneWhen: 'An answer of the wrong shape throws before anything uses it.',
});

const EVAL_DONE =
  'It has at least 3 cases: the main rule, a missing fact and a real failure. It passes today, and a deliberately worse prompt makes it fail.';

/** By `<class> <requirement>`, or by `<requirement>` for any code. */
const RECIPES: Readonly<Record<string, Recipe>> = {
  'prompt CL-TYPE': {
    need: 'harness',
    title: 'Check the prompt files with a script',
    files: ({ file }) => {
      // Every skill has a folder of its own: the one that holds them all.
      const { dir } = placeOf(file);
      return [
        newFile('scripts/validate-prompts.mjs', CHECK_PROMPTS),
        isPlain(dir)
          ? script({
              key: 'validate:prompts',
              command: `node scripts/validate-prompts.mjs ${dir}`,
              where:
                'In "scripts". If this key exists, add only the folder to its command',
            })
          : {
              path: 'package.json',
              code: `// There is no command here: the name of the folder has a sign in it that a shell
// may read as something else. Rename the folder, or add the script
// "validate:prompts" yourself: node scripts/validate-prompts.mjs '<the folder>'`,
            },
      ];
    },
    doneWhen:
      'Every folder with prompts is named in the command, and a prompt without a description makes it exit 1.',
  },
  'prompt CL-GATE': {
    need: 'harness',
    title: 'Run the prompt check on every pull request',
    files: () => [
      workflow({
        steps: ['npm run validate:prompts # or your own check script'],
        notes: [NPM],
      }),
    ],
    doneWhen: 'A broken prompt turns a pull request red.',
  },
  'prompt CL-EVAL': {
    need: 'eval',
    title:
      'Add an eval script whose entry file names this prompt file and checks reference cases',
    files: ({ file }) => {
      const name = evalName(file);
      return [
        jsonFile(`evals/${name}.json`, PROMPT_CASES),
        newFile(`evals/${name}.mts`, promptEval(file, name)),
        script({ key: `${name}:eval`, command: `node evals/${name}.mts` }),
      ];
    },
    doneWhen: EVAL_DONE,
  },
  'CL-EVAL': {
    need: 'eval',
    title: 'Add an eval for this call',
    files: ({ file }) => {
      const name = evalName(file);
      const program = `evals/${name}.mts`;
      // A `.mts` file names an ending, and tsx finds the `.ts` behind it.
      const from = importName({ dir: 'evals', file, ending: '.js' });
      const code = codeEval(name, from);
      return [
        newFile(program, toFinish({ path: program, code, isTest: false })),
        // Unlike Node, tsx also follows imports without an ending.
        script({ key: `${name}:eval`, command: `npx tsx ${program}` }),
      ];
    },
    doneWhen: EVAL_DONE,
  },
  'CL-JUDGE': {
    need: 'eval',
    title: 'Measure a judge against answers a person has marked',
    files: ({ file }) => {
      const name = `judge-${evalName(file)}`;
      const isOurs = isParsed(file);
      return [
        newFile(
          `evals/${name}.mts`,
          `${isOurs ? '' : FOR_ANY_LANGUAGE}${judge(name)}`
        ),
        jsonFile(`evals/${name}-answers.json`, MARKED_ANSWERS),
        { path: '.ai/judge-calibration.json', code: judgeRecord(file, name) },
        script({
          key: `${name}:eval`,
          command: `node evals/${name}.mts`,
          where: isOurs
            ? undefined
            : 'In "scripts". No package.json yet? Make one, {"scripts": {}}, with this line in it',
        }),
      ];
    },
    doneWhen: `A person has marked at least 20 real answers, each with its own id, and at least ${MIN_OF_EACH_KIND} of them are good and ${MIN_OF_EACH_KIND} bad. The judge has run and written its labels file (never write it by hand), and the model and the day of that run are noted. Its two rates, P15 in the report, add up to more than 1.`,
  },
  'CL-GATE': {
    need: 'harness',
    title: 'Test this file on every pull request',
    files: ({ file }, manifests) => {
      const { dir, name, ext } = path.posix.parse(file);
      const own = manifests && packageOf(file, manifests);
      const hasNoTest = own?.hasTest === false;
      // `tsx --test` finds no `.test.tsx`, and Jest before version 30 no
      // `.test.mjs` and no `.test.cjs`.
      const ending = isAnyModule(file)
        ? `.${hasNoTest ? 'm' : ''}js`
        : hasNoTest
          ? ext.replace('x', '')
          : ext;
      const test = path.posix.join(dir, `${name}.test${ending}`);
      const code = startingTest({
        file: test,
        from: importName({ dir, file }),
        isNode: hasNoTest,
      });
      const testFile = newFile(
        test,
        toFinish({ path: test, code, isTest: true })
      );
      const where = manifests ? whereTestsAre(test, manifests) : '';
      return [
        { ...testFile, code: where + testFile.code },
        ...(hasNoTest
          ? [
              script({
                key: 'test',
                command: 'npx tsx --test',
                where: 'In "scripts". Have you a test runner? Use that one',
                folder: own.folder,
              }),
            ]
          : []),
        workflow({
          steps: ['npm ci', 'npm test'],
          folder: own?.folder,
          notes: own ? [NPM] : [NPM, UNKNOWN_PACKAGE],
        }),
      ];
    },
    doneWhen: 'Breaking this file turns a pull request red.',
  },
  'LR7-context-budget': LIMIT_INPUT,
  'LR7-retry': retry(retryAnswer),
  'tool-use LR7-retry': retry(retryToolCall),
  'LR7-schema-tools': {
    need: 'harness',
    title: 'Use tools in one call and ask for the shape in a second',
    files: ({ file, line }) => [{ path: `${file}:${line}`, code: TWO_CALLS }],
    doneWhen: 'No call has both tools and a schema.',
  },
  'text-generation CL-TYPE': checkAnswer,
  'structured-output CL-TYPE': checkAnswer,
  'tool-use CL-TYPE': checkAtPlace({
    title: 'Check what the model asks a tool to do with a schema',
    code: toolCallCheck,
    doneWhen:
      'A tool call with a wrong argument throws before your code uses it.',
  }),
  'embedding CL-TYPE': checkAtPlace({
    title: 'Check the size of the vector before using it',
    code: () => VECTOR,
    doneWhen:
      'A vector of another size throws before it is stored or compared.',
  }),
  'agent-cli CL-TYPE': checkAtPlace({
    title: 'Check what the agent command printed',
    code: () => AGENT_OUTPUT,
    doneWhen:
      'Output that is not the expected JSON throws before anything uses it.',
  }),
  'mcp-tool-surface CL-TYPE': checkAtPlace({
    title: 'Check the tool arguments with a schema',
    code: () => TOOL_ARGUMENTS,
    doneWhen: 'A call with a wrong type returns isError and does nothing.',
  }),
};

/** What to build for `requirement`. Throws when there is no recipe, so a new
 * requirement cannot ship without one. */
export function recipeFor({
  cls,
  requirement,
}: {
  cls: Touchpoint['class'];
  requirement: string;
}): Recipe {
  const recipe =
    RECIPES[`${cls} ${requirement}`] ??
    (cls === 'prompt' ? undefined : RECIPES[requirement]);
  if (!recipe) throw new Error(`no solution for ${cls} ${requirement}`);
  return recipe;
}

/** Signs in a path that could end the comment, the text or the line of code it
 * is written into, signs that do not show, and what starts an expression in a
 * workflow. */
const BREAKS_OUT = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}'"`\\]|\$\{\{/gu;
/** What names the file in its code and in its command. */
const NAMES_FILE: readonly string[] = ['CL-GATE', 'CL-EVAL'];
/** In an import these start something else, or stand for another sign. */
const NOT_IN_IMPORT = /[#?%]/;

/** The recipe with the files for `place`, in any language: a path that could
 * break out of code goes into none. */
export function solutionFor({
  place,
  requirement,
  manifests,
  sources = [],
}: {
  place: Place;
  requirement: string;
  /** Every `package.json` of the project, when the caller has them. */
  manifests?: readonly Manifest[];
  /** For another language than TypeScript: the file of the place, every project
   * file of the repository (`go.mod`, `pom.xml`, each `.csproj`), and for Rust
   * each `src/lib.rs`. They give the names in the code and the folder it goes to.
   * Those above the file are not enough: tests can be a project beside it. */
  sources?: Parameters<typeof languageFiles>[0]['sources'];
}): Solution {
  const recipe = recipeFor({ cls: place.class, requirement });
  const isOurs = place.class === 'prompt' || isParsed(place.file);
  const shown = place.file.replace(BREAKS_OUT, '?');
  // A test imports the file by its name, and an eval by its path. The other
  // languages look at their own paths.
  const imported =
    requirement === 'CL-GATE' ? path.posix.basename(shown) : shown;
  const isRisky =
    isOurs &&
    place.class !== 'prompt' &&
    NAMES_FILE.includes(requirement) &&
    NOT_IN_IMPORT.test(imported);
  if (shown !== place.file || isRisky)
    return {
      ...recipe,
      files: [
        {
          path: `${shown}:${place.line}`,
          code: isRisky
            ? `${NO_CODE}\nAn import cannot name "#", "?" or "%".`
            : NO_CODE,
        },
      ],
    };
  const at = `${place.file}:${place.line}`;
  const files =
    isOurs || requirement === 'CL-JUDGE'
      ? recipe
          .files(place, manifests)
          .map((file) =>
            file.path !== at && isPage(file.path, manifests ?? [])
              ? { ...file, code: NOT_A_PAGE + file.code }
              : file
          )
      : languageFiles({ place, requirement, sources });
  return { ...recipe, files };
}
