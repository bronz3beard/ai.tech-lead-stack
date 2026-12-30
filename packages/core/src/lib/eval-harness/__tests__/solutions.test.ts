import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';
import { parse as parseYaml } from 'yaml';

import { MODELS } from '../../ai/constants';
import type { TouchpointClass } from '../inventory-schema';
import { judgeCalibrationSchema } from '../judge-calibration';
import { commentMark, lex } from '../lex';
import { CODE_FILE, type Manifest } from '../package-scripts';
import { type Solution, solutionFor } from '../solutions';
import { type Files, graphOf } from './fixtures/graph-of';
import { isStop } from './fixtures/open-line';
import { stateOf } from './fixtures/state-of';
import { typeErrors } from './fixtures/type-errors';

interface Row {
  cls: TouchpointClass;
  requirement: string;
  /** Only where the recipe asks for it. */
  callee?: string;
  file: string;
  repo: Files;
  /** The place's file with the recipe's code put in at its line. */
  body?: (code: string) => string;
  /** The part only the developer can write. The gap stays until it is there. */
  written?: (built: Files) => Files;
}

const F = 'src/f.ts';
const PKG = '{"scripts":{"test":"jest"}}';
/** Code that calls a local model. */
const call = (body: string) =>
  `import { embed, embedMany, generateText, Output, streamObject, streamText } from 'ai';\nimport OpenAI from 'openai';\nimport { z } from 'zod';\nimport { createOpenAI } from '@ai-sdk/openai';\nconst client = new OpenAI({ baseURL: 'http://localhost:11434/v1' });\nconst local = createOpenAI({ baseURL: 'http://localhost:11434/v1' });\nconst model = local('qwen3:8b');\nconst embedder = local.embedding('nomic-embed-text');\nexport async function f(system: string, prompt: string) {\n${body}\n}\n`;
const SPAWNED = 'spawnSync(argv[0], argv.slice(1))';
const agent = (body: string, run = SPAWNED) =>
  `import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';\nimport { promisify } from 'node:util';\nimport { z } from 'zod';\nexport ${run.startsWith('await') ? 'async ' : ''}function f(q: string) {\n${run.includes('argv') ? "const argv = ['codex', 'exec', q];\n" : ''}const run = ${run};\n${body}\n}\n`;
const mcp = (body: string) =>
  `import { z } from 'zod';\nimport { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';\nimport { Server } from '@modelcontextprotocol/sdk/server/index.js';\nconst server = new Server({ name: 'x', version: '1' }, {});\nconst go = (p: unknown) => ({ content: [{ type: 'text' as const, text: String(p) }] });\nserver.setRequestHandler(CallToolRequestSchema, async (request) => {\n${body}\n});\n`;

const TEXT = 'const { text } = await generateText({ model, system, prompt });';
const TOOLS =
  'const result = await generateText({ model, tools: {}, system, prompt });';
const SHAPED =
  'const { output } = await generateText({ model, output: Output.object({ schema }), prompt });';
const SCHEMA = 'const schema = z.object({ a: z.string() });\nconst tools = {};';
const VECTOR =
  'const { embedding } = await embed({ model: embedder, value: prompt });';

/** Sends the text on, so a wrong answer can do harm. */
const POSTED = call(
  `${TEXT}\nawait fetch('https://x.example', { method: 'POST', body: text });`
);
const JS = 'src/g.js';
/** What is left to the developer in a new test or eval: the import of their own
 * function, and the call in the place of the line that stops the program. */
const IMPORT = (text: string) =>
  text.replace('// import { ask }', 'import { f as ask }');
const CALL = (text: string) =>
  text.replace(/throw new Error\(.Not written yet.*\);/, "return ask('x');");
const withOwn = (file: string) => (built: Files) => ({
  ...built,
  [file]: CALL(IMPORT(built[file])),
});
/** Takes the comment off the check a recipe leaves to the developer, and gives on
 * only what it let through, as the recipe asks. */
const withCheck = (built: Files) => {
  const text = built[F].replace(/^\/\/ (?=const |if |for |  return )/gm, '');
  const [, checked] = /^const (answer|args|vectors?) = /m.exec(text)!;
  return {
    ...built,
    [F]: text.replace(/return .*;(?=\n\}\n$)/, `return ${checked};`),
  };
};
/** Takes the comment off the lines for one way to run a command. */
const withRun = (way: string) => (built: Files) => ({
  ...built,
  [F]: built[F].replace(
    new RegExp(`(// ${way}.*\\n)((?:// (?:if|const) .*\\n?)+)`),
    (_, head: string, lines: string) => head + lines.replace(/^\/\/ /gm, '')
  ),
});
/** Answers that the check of a recipe reaches when the developer says where they
 * are: the class, the code, and what the developer changes in the recipe. */
const CHECKED_BY_HAND: [TouchpointClass, string, (text: string) => string][] = [
  [
    'structured-output',
    "const done = await client.chat.completions.create({ model: 'qwen3:8b', response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] });\nconst text = done.choices[0].message.content ?? '';\nreturn JSON.parse(text);",
    (text) => text,
  ],
  [
    'tool-use',
    "const result = await client.chat.completions.create({ model: 'qwen3:8b', tools: [], messages: [{ role: 'user', content: prompt }] });\nreturn JSON.parse(result.choices[0].message.tool_calls![0].function.arguments);",
    (text) =>
      text
        .replace(
          'result.toolCalls[0]',
          'result.choices[0].message.tool_calls?.[0]'
        )
        .replace('toolCall.input', 'JSON.parse(toolCall.function.arguments)'),
  ],
  [
    'embedding',
    'const { embeddings } = await embedMany({ model: embedder, values: [prompt] });\nreturn embeddings;',
    (text) =>
      text.replace(/const vector = .*\n\/\/ or, for a list of vectors: /, ''),
  ],
];
/** Streams with data that nobody checks: the class, the call, and its data. */
const STREAMS: [TouchpointClass, string, string][] = [
  [
    'tool-use',
    'const result = streamText({ model, tools: {}, prompt });',
    '(await result.toolCalls)[0].input',
  ],
  [
    'text-generation',
    'const result = streamText({ model, prompt });',
    'JSON.parse(await result.text)',
  ],
  [
    'structured-output',
    'const result = streamText({ model, output: Output.json(), prompt });',
    'await result.output',
  ],
  [
    'structured-output',
    "const result = streamObject({ model, output: 'no-schema', prompt });",
    'await result.object',
  ],
];
const inJs = (code: string) => code.replaceAll(': string', '');
/** Changes the developer's own code, as a recipe asks. */
const withChange =
  (file: string, change: (text: string) => string) =>
  (built: Files): Files => ({ ...built, [file]: change(built[file]) });
/** Adds the import of its helper that a recipe names. */
const withHelper = withChange(F, (text) => {
  const needs = /^\/\/ Needs: (import .* from '\.\/.*;)$/m.exec(text);
  return needs ? `${needs[1]}\n${text}` : text;
});
const AT_MODULE =
  "export const hello = await generateText({ model, prompt: 'Hi' });\n";
/** Calls that keep all they have when their input, marked here, gets a limit. */
const LIMITED: [TouchpointClass, string][] = [
  [
    'text-generation',
    'return generateText({ model, system: <<system>>, prompt: <<prompt>> });',
  ],
  [
    'text-generation',
    "return streamText({ model, system: <<system>>, messages: <<[{ role: 'user', content: prompt }]>> });",
  ],
  [
    'structured-output',
    `${SCHEMA}\nconst { output } = await generateText({ model, output: Output.object({ schema }), prompt: <<prompt>> });\nreturn output.a;`,
  ],
  [
    'tool-use',
    'const { toolCalls } = await generateText({ model, tools: {}, system: <<system>>, prompt: <<prompt>> });\nreturn toolCalls;',
  ],
  [
    'embedding',
    'const { embedding } = await embed({ model: embedder, value: <<prompt>> });\nreturn embedding;',
  ],
  [
    'embedding',
    'const { embeddings } = await embedMany({ model: embedder, values: <<[system, prompt]>> });\nreturn embeddings;',
  ],
  [
    'text-generation',
    "const { choices } = await client.chat.completions.create({ model: 'qwen3:8b', messages: <<[{ role: 'user', content: prompt }]>> });\nreturn choices[0].message.content;",
  ],
  [
    'embedding',
    "const { data } = await client.embeddings.create({ model: 'nomic-embed-text', input: <<prompt>> });\nreturn data[0].embedding;",
  ],
];
/** The name of the call in `own` when it streams. */
const streamIn = (own: string) =>
  /stream(?:Text|Object)|chat\.completions\.stream/.exec(own)?.[0];
/** Calls whose answer may not fit: the class, the call, and what it gives. */
const RETRIED: [TouchpointClass, string, string][] = [
  [
    'structured-output',
    'const { output } = await generateText({ model, output: Output.object({ schema }), system, prompt });',
    'output',
  ],
  [
    'structured-output',
    'const result = streamText({ model, output: Output.object({ schema }), system, prompt });',
    'await result.output',
  ],
  [
    'structured-output',
    'const result = streamObject({ model, schema, system, prompt });',
    'await result.object',
  ],
  [
    'structured-output',
    "const stream = client.chat.completions.stream({ model: 'qwen3:8b', response_format: { type: 'json_schema', json_schema: {} }, messages: [{ role: 'user', content: prompt }] });\nconst text = (await stream.finalContent()) ?? '';",
    'JSON.parse(text)',
  ],
  [
    'structured-output',
    "const { choices } = await client.chat.completions.create({ model: 'qwen3:8b', response_format: { type: 'json_schema', json_schema: {} }, messages: [{ role: 'user', content: prompt }] });",
    "schema.parse(JSON.parse(choices[0].message.content ?? ''))",
  ],
  [
    'tool-use',
    'const result = await generateText({ model, tools: {}, system, prompt });',
    'result',
  ],
];
const OUTPUT = 'output: Output.object({ schema }), ';
const BOTH = `const { output } = await generateText({ model, tools, ${OUTPUT}prompt });`;
const STREAMED =
  'const answer = streamText({ model, tools: {}, system, prompt });\nreturn answer.toUIMessageStreamResponse();';
const unlimited = (own: string) => own.replace(/<<|>>/g, '');
const limited = (own: string) =>
  own.replace(/<<(.*?)>>/g, (_, value) => `fitToContext(${value}, 3000)`);
/** The part of the package that the rows use; it is not installed here. */
const OPENAI = `declare module 'openai' {
  type Message = { role: 'user' | 'system'; content: string };
  export default class OpenAI {
    constructor(options: { baseURL: string });
    chat: { completions: { stream(o: object): { finalContent(): Promise<string | null> }; create(o: { model: string; messages: Message[]; response_format?: object; tools?: object[] }): Promise<{ choices: { message: { content: string | null; tool_calls?: { function: { arguments: string } }[] } }[] }> } };
    embeddings: { create(o: { model: string; input: string | string[] }): Promise<{ data: { embedding: number[] }[] }> };
  }
}`;
const PROMPT = '---\nname: a\ndescription: b\nmodes: [mcp]\n---\nDo it.\n';
const P = '.ai/skills/a.md';
const SKILL = '.claude/skills/review/SKILL.md';
/** What their evals are called: without the first dot, so with a hash. */
const P_NAME = 'ai--skills--a-068731ef';
const SKILL_NAME = 'claude--skills--review--SKILL-23666010';
const NAME = (prompt: string) => (text: string) =>
  text.replace("PROMPT = ''", `PROMPT = '${prompt}'`);
const UNSTOP = (text: string) =>
  text.replace(/^throw new Error\('Not written yet.*\n/m, '');
/** Names the prompt in the eval, as its comment asks once the cases are real. */
const withPrompt = (evalFile: string, prompt: string) => (built: Files) => ({
  ...built,
  [evalFile]: UNSTOP(NAME(prompt)(built[evalFile])),
});
const CI = '.github/workflows/ai-checks.yml';
const RECORD = '.ai/judge-calibration.json';
/** Fills in the day the judge ran. */
const withDate = (built: Files) => ({
  ...built,
  [RECORD]: built[RECORD].replace('<YYYY-MM-DD>', '2026-12-24'),
});
const LABELS =
  '{"id":"1","human":true,"judge":true}\n{"id":"2","human":true,"judge":true}\n{"id":"3","human":true,"judge":true}\n{"id":"4","human":false,"judge":false}\n{"id":"5","human":false,"judge":false}\n{"id":"6","human":false,"judge":false}\n';
/** What a run of the judge leaves. */
const withLabels = (built: Files) => ({
  ...built,
  'evals/judge-src--f-labels.jsonl': LABELS,
});
const CHECKED = '{"scripts":{"validate:prompts":"node check.mjs .ai/skills"}}';

const ROWS: Row[] = [
  {
    cls: 'text-generation',
    requirement: 'CL-JUDGE',
    file: F,
    repo: { [F]: call(`${TEXT}\nreturn text;`), 'package.json': PKG },
    written: (built) => withDate(withLabels(built)),
  },
  {
    cls: 'text-generation',
    requirement: 'CL-EVAL',
    file: F,
    repo: { [F]: call(`${TEXT}\nreturn text;`), 'package.json': PKG },
    written: withOwn('evals/src--f.mts'),
  },
  {
    cls: 'text-generation',
    requirement: 'CL-EVAL',
    file: 'app/api/chat/route.js',
    repo: {
      'app/api/chat/route.js': inJs(call(`${TEXT}\nreturn text;`)),
      'package.json': PKG,
    },
    written: withOwn('evals/app--api--chat--route.mts'),
  },
  {
    cls: 'text-generation',
    requirement: 'CL-EVAL',
    file: 'src/View.tsx',
    repo: {
      'src/View.tsx': call(`${TEXT}\nreturn text;`),
      'package.json': PKG,
    },
    written: withOwn('evals/src--View.mts'),
  },
  {
    cls: 'prompt',
    requirement: 'CL-EVAL',
    file: P,
    repo: { [P]: PROMPT, 'package.json': PKG },
    written: withPrompt(`evals/${P_NAME}.mts`, P),
  },
  {
    cls: 'prompt',
    requirement: 'CL-EVAL',
    file: SKILL,
    repo: { [SKILL]: PROMPT, 'package.json': PKG },
    written: withPrompt(`evals/${SKILL_NAME}.mts`, SKILL),
  },
  ...RETRIED.map(([cls, own, answer]): Row => {
    const inPlace = `${own}\nreturn ${answer};`;
    return {
      cls,
      requirement: 'LR7-retry',
      callee: streamIn(own),
      file: F,
      repo: { [F]: call(`${SCHEMA}\n${inPlace}`), 'package.json': PKG },
      body: (code) => call(`${SCHEMA}\n${code}\n${inPlace}`),
      // Moves the call into the callback, and returns what that gives.
      written: withChange(F, (text) =>
        text
          .replace(inPlace, 'return answer;')
          .replace(/throw new Error\('Not written yet'\);.*/, () =>
            cls === 'tool-use' || streamIn(own) ? own : inPlace
          )
          .replace(/^ {2}\/\/ (?=const |if |for |return )/gm, '')
      ),
    };
  }),
  {
    cls: 'tool-use',
    requirement: 'LR7-retry',
    callee: 'streamText',
    file: F,
    repo: { [F]: call(STREAMED), 'package.json': PKG },
    body: (code) => call(`${code}\n${STREAMED}`),
    written: withChange(F, (text) =>
      text.replace(
        'streamText({ ',
        'streamText({ repairToolCall: repairWith(model), '
      )
    ),
  },
  {
    cls: 'tool-use',
    requirement: 'LR7-schema-tools',
    file: F,
    repo: {
      [F]: call(`${SCHEMA}\n${BOTH}\nreturn output;`),
      'package.json': PKG,
    },
    body: (code) => call(`${SCHEMA}\n${BOTH}\n${code}\nreturn output;`),
    written: (built) => ({
      ...built,
      [F]: built[F].replace(BOTH, () =>
        BOTH.replace('{ output }', '{ text: found }').replace(OUTPUT, '')
      ).replace(/^\/\/ (?=const |  \w+[,:]|\}\);)/gm, ''),
    }),
  },
  ...LIMITED.map(([cls, own]): Row => ({
    cls,
    requirement: 'LR7-context-budget',
    file: F,
    repo: { [F]: call(unlimited(own)), 'package.json': PKG },
    body: (code) => call(`${code}\n${unlimited(own)}`),
    written: withChange(F, (text) =>
      text.replace(unlimited(own), () => limited(own))
    ),
  })),
  {
    cls: 'text-generation',
    requirement: 'LR7-context-budget',
    file: JS,
    repo: { [JS]: inJs(call(`${TEXT}\nreturn text;`)), 'package.json': PKG },
    body: (code) => inJs(call(`${code}\n${TEXT}\nreturn text;`)),
    written: withChange(JS, (text) =>
      text.replace(
        'system, prompt }',
        'system: fitToContext(system, 500), prompt: fitToContext(prompt, 3000) }'
      )
    ),
  },
  {
    cls: 'text-generation',
    requirement: 'LR7-context-budget',
    file: F,
    // Outside any function, where the scan reads no `const` around the call.
    repo: { [F]: call('') + AT_MODULE, 'package.json': PKG },
    body: (code) => `${call('')}${code}\n${AT_MODULE}`,
    written: withChange(F, (text) =>
      text.replace("'Hi'", "fitToContext('Hi', 3000)")
    ),
  },
  {
    cls: 'text-generation',
    requirement: 'CL-GATE',
    file: F,
    repo: { [F]: POSTED, 'package.json': PKG },
    written: withOwn('src/f.test.ts'),
  },
  {
    cls: 'text-generation',
    requirement: 'CL-GATE',
    file: JS,
    repo: { [JS]: inJs(POSTED), 'package.json': PKG },
    written: withOwn('src/g.test.js'),
  },
  {
    cls: 'prompt',
    requirement: 'CL-TYPE',
    file: P,
    repo: { [P]: PROMPT, 'package.json': PKG },
  },
  {
    cls: 'prompt',
    requirement: 'CL-TYPE',
    file: SKILL,
    repo: { [SKILL]: PROMPT, 'package.json': PKG },
  },
  {
    cls: 'prompt',
    requirement: 'CL-GATE',
    file: P,
    // A script counts only when the program it runs is there.
    repo: {
      [P]: PROMPT,
      'package.json': CHECKED,
      'check.mjs': 'export {};\n',
    },
  },
  {
    cls: 'text-generation',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: call(`${TEXT}\nreturn JSON.parse(text);`),
      'package.json': PKG,
    },
    body: (code) => call(`${TEXT}\n${code}\nreturn JSON.parse(text);`),
    written: withCheck,
  },
  {
    cls: 'tool-use',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: call(`${TOOLS}\nreturn result.toolCalls[0].input;`),
      'package.json': PKG,
    },
    body: (code) =>
      call(`${TOOLS}\n${code}\nreturn result.toolCalls[0].input;`),
    written: withCheck,
  },
  {
    cls: 'embedding',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: call(`${VECTOR}\nreturn embedding;`),
      'package.json': PKG,
    },
    body: (code) => call(`${VECTOR}\n${code}\nreturn embedding;`),
    written: withCheck,
  },
  ...CHECKED_BY_HAND.map(([cls, own, change]): Row => ({
    cls,
    requirement: 'CL-TYPE',
    file: F,
    repo: { [F]: call(own), 'package.json': PKG },
    body: (code) => call(own.replace(/\n(?=return)/, () => `\n${code}\n`)),
    written: (built) => withCheck({ ...built, [F]: change(built[F]) }),
  })),
  ...STREAMS.map(([cls, own, data]): Row => ({
    cls,
    requirement: 'CL-TYPE',
    callee: /stream\w+/.exec(own)![0],
    file: F,
    repo: { [F]: call(`${own}\nreturn ${data};`), 'package.json': PKG },
    body: (code) => call(`${own}\n${code}\nreturn ${data};`),
    written: withCheck,
  })),
  {
    cls: 'agent-cli',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: agent('return JSON.parse(run.stdout.toString());'),
      'package.json': PKG,
    },
    body: (code) => agent(`${code}\nreturn JSON.parse(run.stdout.toString());`),
    written: withRun('spawnSync'),
  },
  ...[
    'execFileSync(argv[0], argv.slice(1))',
    "execFileSync('codex', ['exec', q])",
  ].map((run): Row => ({
    cls: 'agent-cli',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: agent('return JSON.parse(run.toString());', run),
      'package.json': PKG,
    },
    body: (code) => agent(`${code}\nreturn JSON.parse(run.toString());`, run),
    written: withRun('execFileSync'),
  })),
  {
    cls: 'mcp-tool-surface',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: mcp('return go(request.params.arguments?.path);'),
      'package.json': PKG,
    },
    body: (code) => mcp(`${code}\nreturn go(request.params.arguments?.path);`),
    written: withCheck,
  },
];

const withoutComments = (code: string) => code.replace(/^\/\/.*\n?/gm, '');
const jsonIn = (code: string) => JSON.parse(withoutComments(code));

/** `package.json` with the scripts a recipe adds. */
const withScripts = (manifest: string, code: string) => {
  const pkg = JSON.parse(manifest);
  Object.assign(pkg.scripts, JSON.parse(`{${withoutComments(code)}}`));
  return JSON.stringify(pkg);
};

/** The list of measured judges with the record a recipe adds. */
const withRecord = (list: string | undefined, code: string) => {
  const records = list ? JSON.parse(list).records : [];
  return JSON.stringify({
    version: 1,
    records: [...records, ...jsonIn(code).records],
  });
};

const manifestsIn = (repo: Files): Manifest[] =>
  Object.entries(repo)
    .filter(([file]) => path.posix.basename(file) === 'package.json')
    .map(([file, text]) => ({
      dir: path.posix.dirname(file).replace(/^\.$/, ''),
      scripts: JSON.parse(text).scripts,
    }));

/** The repository after a developer has put the recipe in, and kept each file
 * that was there, as its first line asks. */
const paste = (
  { repo, file, body }: Pick<Row, 'repo' | 'file' | 'body'>,
  solution: Solution
): Files => {
  const built = { ...repo };
  for (const { path: to, code } of solution.files)
    if (body && to.startsWith(`${file}:`)) built[file] = body(code);
    else if (path.posix.basename(to) === 'package.json')
      built[to] = withScripts(repo[to], code);
    else if (to === RECORD) built[to] = withRecord(repo[to], code);
    else if (repo[to] === undefined)
      built[to] = to.endsWith('.json') ? withoutComments(code) : code;
    else expect(code.split('\n')[0]).toContain('If this file exists, keep it');
  return built;
};

/** Runs `node <args>` in a folder that holds `files`. */
function runNode(files: Files, ...args: string[]) {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'eh-recipe-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
      writeFileSync(path.join(cwd, name), text);
    }
    const run = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
    return { status: run.status, output: run.stdout + run.stderr };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const syntaxErrors = (files: Files) =>
  Object.entries(files)
    .filter(([name]) => CODE_FILE.test(name))
    .flatMap(([fileName, text]) =>
      ts
        .transpileModule(text, {
          fileName,
          reportDiagnostics: true,
          compilerOptions: { target: ts.ScriptTarget.ESNext },
        })
        .diagnostics!.map(
          (d) => `${fileName}: ${JSON.stringify(d.messageText)}`
        )
    );

/** The gaps of a repository, as `<file> <requirement>`. */
const gapsIn = async (files: Files) =>
  (await graphOf(files)).gaps.map(
    (g) => `${g.touchpointId.split('#')[0]} ${g.requirement}`
  );

/** What the scan says of one check at the first call in `file`. */
const verdictOf = async (files: Files, requirement: string, file = F) => {
  const { touchpoints, gaps } = await graphOf(files);
  const { id, unknown } = touchpoints.find((t) => t.file === file)!;
  const isHere = (g: (typeof gaps)[number]) =>
    g.touchpointId === id && g.requirement === requirement;
  if (gaps.some(isHere)) return 'missing';
  const name = `control:${requirement}`.replace('control:LR7-', 'lr7:');
  return unknown.includes(name) ? 'could not tell' : 'closed';
};

it.each(ROWS)(
  'the recipe for $cls $requirement in $file closes its gap',
  async (row) => {
    const { cls, requirement, file, repo, written } = row;
    const verdictIn = (files: Files) => verdictOf(files, requirement, file);
    expect(await verdictIn(repo)).toBe('missing');
    const place = (await graphOf(repo)).touchpoints.find(
      (t) => t.file === file
    )!;
    expect(place.class).toBe(cls);
    const pasted = paste(row, solutionFor({ place, requirement }));
    if (written) expect(await verdictIn(pasted)).toBe('missing');
    const built = written ? written(pasted) : pasted;
    expect(syntaxErrors(pasted)).toEqual([]);
    expect(syntaxErrors(built)).toEqual([]);
    // "It could not tell" is not enough: the scan has to see what was built.
    expect(await verdictIn(built)).toBe('closed');
    const isNew = (gap: string) => !(gap.split(' ')[0] in repo);
    expect((await gapsIn(built)).filter(isNew)).toEqual([]);
  }
);

// A program that still stops at its first line tests nothing.
it.each([
  [F, 'CL-GATE', 'src/f.test.ts', IMPORT, CALL],
  [JS, 'CL-GATE', 'src/g.test.js', IMPORT, CALL],
  [F, 'CL-EVAL', 'evals/src--f.mts', IMPORT, CALL],
  [P, 'CL-EVAL', `evals/${P_NAME}.mts`, NAME(P), UNSTOP],
])(
  'closes the gap of %s %s only when all of %s is written',
  async (file, requirement, to, first, second) => {
    const cls = file === P ? 'prompt' : 'text-generation';
    const own = file === P ? PROMPT : POSTED;
    const repo = {
      [file]: file === JS ? inJs(own) : own,
      'package.json': PKG,
    };
    const place = { class: cls, file, line: 1 } as const;
    const pasted = paste({ repo, file }, solutionFor({ place, requirement }));
    const hasGap = async (text: string) =>
      (await gapsIn({ ...pasted, [to]: text })).includes(
        `${file} ${requirement}`
      );
    const text = pasted[to];
    expect(await hasGap(text)).toBe(true);
    expect(await hasGap(first(text))).toBe(true);
    expect(await hasGap(second(text))).toBe(true);
    expect(await hasGap(second(first(text)))).toBe(false);
  }
);

it('leaves no type error in the code around it, untouched or filled in', () => {
  const inPlace = ROWS.filter((row) => row.body && row.file === F);
  const repos = inPlace.flatMap((row) => {
    const place = { class: row.cls, file: F, line: 1, callee: row.callee };
    const { requirement, written = (built) => built } = row;
    const pasted = paste(row, solutionFor({ place, requirement }));
    return [pasted, written(pasted)].map((built) => ({
      ...withHelper(built),
      'openai.d.ts': OPENAI,
    }));
  });
  expect(typeErrors(repos)).toEqual([]);
});

describe('the pull request job', () => {
  const NONE = '{"scripts":{}}';
  const APP = 'packages/app/src/f.ts';
  /** Where the job runs its steps, and the test script there. */
  const jobOf = (repo: Files, file: string) => {
    const place = { class: 'text-generation', file, line: 1 } as const;
    const manifests = manifestsIn(repo);
    const solution = solutionFor({ place, requirement: 'CL-GATE', manifests });
    const built = paste({ repo, file }, solution);
    const { steps } = parseYaml(built[CI]).jobs.checks;
    const dirs = steps.slice(1).map((s: Record<string, string>) => {
      return s['working-directory'] ?? '';
    });
    const manifest = built[path.posix.join(dirs[0], 'package.json')];
    return {
      runs: steps.slice(1).map((s: { run: string }) => s.run),
      dirs,
      test: JSON.parse(manifest ?? NONE).scripts.test,
      built,
      text: built[CI],
    };
  };

  it.each([
    ['the root', { 'package.json': PKG }, F, '', 'jest'],
    ['a root without tests', { 'package.json': NONE }, F, '', 'npx tsx --test'],
    [
      'the root of npm init',
      {
        'package.json':
          '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}',
      },
      F,
      '',
      'npx tsx --test',
    ],
    [
      'a component of a root without tests',
      { 'package.json': NONE },
      'src/f.tsx',
      '',
      'npx tsx --test',
    ],
    [
      'a JavaScript file of a root without tests',
      { 'package.json': NONE },
      JS,
      '',
      'npx tsx --test',
    ],
    [
      'a package with tests',
      { 'package.json': NONE, 'packages/app/package.json': PKG },
      APP,
      'packages/app',
      'jest',
    ],
    [
      'a package without tests',
      { 'package.json': PKG, 'packages/app/package.json': NONE },
      APP,
      'packages/app',
      'npx tsx --test',
    ],
  ])(
    'runs a test script that is there: %s',
    async (_, own, file, dir, test) => {
      const repo = { ...own, [file]: POSTED } as Files;
      const job = jobOf(repo, file);
      expect(job.runs).toEqual(['npm ci', 'npm test']);
      expect(job).toMatchObject({ dirs: [dir, dir], test });
      // The test of a project without a runner is for the one it gets.
      const testFile = file
        .replace(/\.tsx?$/, '.test.ts')
        .replace(/\.js$/, '.test.mjs');
      const isNode = job.built[testFile].includes(
        "\nimport { it } from 'node:test';"
      );
      expect(isNode).toBe(test !== 'jest');
      const written = withOwn(testFile)(job.built);
      expect(await gapsIn(written)).not.toContain(`${file} CL-GATE`);
    }
  );

  it.each([
    ...['@acme/web', 'null', 'true', '123', '%a', '- name', '#x'],
    ...['my app', 'key: value', 'a\u00a0b', '$(id)', '[a]', '&a', '*', '!a'],
  ])('runs in a folder called %s', async (name) => {
    const file = `${name}/f.ts`;
    const repo = { [`${name}/package.json`]: PKG, [file]: POSTED };
    const { dirs, built } = jobOf(repo, file);
    expect(dirs).toEqual([name, name]);
    const written = withOwn(`${name}/f.test.ts`)(built);
    expect(await gapsIn(written)).not.toContain(`${file} CL-GATE`);
  });

  /** The first line of the starting test in a package with these scripts. */
  const firstLineWith = (scripts: Record<string, string>, dir = '') => {
    const file = path.posix.join(dir, F);
    const place = { class: 'text-generation', file, line: 1 } as const;
    const manifests = [{ dir, scripts }];
    const { files } = solutionFor({ place, requirement: 'CL-GATE', manifests });
    return files[0].code.split('\n').slice(0, 2);
  };

  /** The settings of mocha can name more, and nobody has read them. */
  const ALSO = ' and those that your mocha settings name';
  it.each([
    ['node --test tests/', '`tests/`'],
    ['node --test ./tests', '`./tests`'],
    ["node --test 'test/**/*.test.js'", '`test/**/*.test.js`'],
    ['tsc -p . && node --import tsx --test tests/', '`tests/`'],
    ['tsx --test a.test.ts b.test.ts', '`a.test.ts`, `b.test.ts`'],
    ['jest src/unit', '`src/unit`'],
    ['NODE_ENV=test jest --coverage src/unit --ci', '`src/unit`'],
    ['jest --testPathPattern=unit', '`unit`'],
    ['node --test --test-name-pattern "a b" tests/ 2>&1', '`tests/`'],
    ['vitest run packages/a --reporter verbose', '`packages/a`'],
    ['vitest run --dir tests', '`tests`'],
    ['mocha test', `\`test\`${ALSO}`],
    // Without a path it looks in one folder only.
    ['mocha', `\`./test/\`${ALSO}`],
    ['nyc mocha -r ts-node/register --globals app', `\`./test/\`${ALSO}`],
    ['mocha --spec test', `\`test\`${ALSO}`],
    ['npm run test:unit', '`src/unit`'],
    // A flag that takes no value does not hide the path after it.
    ...['colors', 'expand', 'json', 'updateSnapshot', 'onlyChanged'].map(
      (flag) => [`jest --${flag} src/unit`, '`src/unit`']
    ),
    ['vitest run --globals packages/a', '`packages/a`'],
    ['node --test --test-only tests/', '`tests/`'],
    // The same flag takes a value for one of them and none for another.
    ['jest -w 2 src/unit', '`src/unit`'],
    ['vitest -w tests', '`tests`'],
    ['vitest watch --bail 1 tests', '`tests`'],
    ['mocha --bail -u tdd test', `\`test\`${ALSO}`],
    ['bun test tests/', '`tests/`'],
    ['playwright test e2e', '`e2e`'],
    ['cd app && jest tests', '`app/tests`'],
    ['node --test --experimental-loader ./load.mjs tests/', '`tests/`'],
    ['ava -t tests', '`tests`'],
    ['jest --forceExit tests', '`tests`'],
    ['mocha --diff tests', `\`tests\`${ALSO}`],
  ])('says that npm test does not run the new test: %s', (test, where) => {
    const scripts = { test, 'test:unit': 'jest src/unit' };
    for (const dir of ['', 'packages/app']) {
      const [first, second] = firstLineWith(scripts, dir);
      expect(first).toBe(
        `// \`npm test\` runs only the tests in ${where}: put this file there and correct its import.`
      );
      expect(second).toContain('If this file exists, keep it');
    }
  });

  it.each([
    ...['jest', 'vitest run', 'node --test', 'ava', 'turbo run test'],
    // The new test is there.
    ...['jest src', 'jest f.test', 'vitest run src/', 'node --test .'],
    ...['node --test src/', "node --test 'src/**/*.test.ts'", 'jest ./src/f'],
    // These name something else.
    ...['jest --config config/jest.config.js', 'jest -c config/jest.json'],
    ...['node --import ./setup.js --test', 'mocha -r ts-node/register src'],
    'mocha --spec "src/**/*.test.ts"',
    ...['vitest run --reporter verbose', 'jest && eslint lib/'],
    ...['node --test --test-reporter spec', 'jest --maxWorkers 2'],
    ...['jest -t "adds one"', 'jest --coverageDirectory ./cov'],
    ...['vitest --root packages/a', 'vitest run --exclude e2e/**'],
    ...['jest -w 2', 'vitest run --bail 1', 'vitest watch'],
    ...["jest --globals '{}'", 'vitest -u all'],
    // Every word up to the next flag is a value of these.
    ...['jest --projects packages/a packages/b --ci', 'jest --roots lib test'],
    ...['jest --reporters default jest-junit', 'jest --selectProjects a b'],
    ...['jest --testPathIgnorePatterns e2e unit', 'jest --testMatch "a" "b"'],
    'jest --coverageReporters text lcov',
    // One of them runs all, or the folder is not known.
    ...['jest src/unit && vitest run', 'cd ../.. && jest packages/b'],
    ...['jest $TESTS', 'jest ../other'],
  ])('does not say so where npm test runs it, or may run it: %s', (test) => {
    const [first] = firstLineWith({ test });
    expect(first).toContain('If this file exists, keep it');
  });

  /** The form of a key; no one uses it. */
  const KEY = ['sk', 'ant', 'api03', 'x'.repeat(40)].join('-');
  it.each([
    [
      'cd "a\nprocess.exit(1)" && jest tests/',
      '`a\\u000aprocess.exit(1)/tests/`',
    ],
    ['jest "a\u2028b/"', '`a\\u2028b/`'],
    ['jest "\u202Etests/"', '`\\u202etests/`'],
    [`jest tests ${KEY}`, '`tests`, `…`'],
    [`jest ${'x'.repeat(1_000)}/`, `\`${'x'.repeat(120)}\``],
  ])('names no more of a script than a path in one line: %j', (test, where) => {
    const [first, second] = firstLineWith({ test });
    expect(first).toBe(
      `// \`npm test\` runs only the tests in ${where}: put this file there and correct its import.`
    );
    expect(second).toContain('If this file exists, keep it');
  });

  it('says what it does not know when nobody gives it the packages', () => {
    const place = { class: 'text-generation', file: F, line: 1 } as const;
    const { files } = solutionFor({ place, requirement: 'CL-GATE' });
    expect(files.map((f) => f.path)).toEqual(['src/f.test.ts', CI]);
    expect(files[1].code).toMatch(
      /^# .*working-directory.*No "test" script\?/m
    );
  });
});

describe('the check of what an agent command printed', () => {
  const place = { class: 'agent-cli', file: F, line: 1 } as const;
  const [{ code }] = solutionFor({ place, requirement: 'CL-TYPE' }).files;
  /** The pasted check, with a program that prints `says` for the agent. */
  const checked = (way: string, says: string, end = '') => {
    const run =
      way === 'spawnSync' ? SPAWNED : `${way}(argv[0], argv.slice(1))`;
    const text = agent(`${code}\nreturn answer;`, run).replace(
      "['codex', 'exec', q]",
      `[process.execPath, '-e', ${JSON.stringify(`console.log(${JSON.stringify(says)});${end}`)}]`
    );
    return withRun(way.replace(/[\\()]/g, '\\$&'))({
      [F]: text.replace('replaceWithYourFields', 'verdict'),
    });
  };
  const outputOf = (files: Files) =>
    runNode(
      {
        ...files,
        'node_modules/zod/index.mjs': `export { z } from ${JSON.stringify(pathToFileURL(require.resolve('zod')))};`,
        'node_modules/zod/package.json': '{"main":"index.mjs"}',
        'run.ts':
          "import { f } from './src/f.ts';\nconsole.log((await f('')).verdict);",
      },
      'run.ts'
    ).output;

  it.each(['spawnSync', 'execFileSync', 'await promisify(execFile)'])(
    'works for %s',
    (way) => {
      const right = checked(way, '{"verdict":"ok"}');
      expect(typeErrors([right])).toEqual([]);
      expect(outputOf(right)).toBe('ok\n');
      expect(outputOf(checked(way, '{"verdict":7}'))).toContain('ZodError');
      expect(outputOf(checked(way, 'Sure!'))).toContain('SyntaxError');
      const failed = checked(way, '{"verdict":"ok"}', 'process.exit(3)');
      expect(outputOf(failed)).toMatch(/The agent failed|Command failed/);
    }
  );

  it.each([
    ["await promisify(execFile)('codex', ['exec', q])", true],
    ["await execa('codex', ['exec', q])", true],
    ['await execa(argv[0], argv.slice(1))', false],
    ['spawn(argv[0], argv.slice(1))', false],
  ])('says whether the report sees a check of %s', async (run, isSeen) => {
    const check = 'Answer.parse(JSON.parse(run.stdout));';
    const text = agent(
      `const Answer = z.object({ a: z.string() });\nreturn ${check}`,
      run
    );
    const file = isSeen ? text.replace(/const argv = .*\n/, '') : text;
    const repo = {
      [F]: `import { execa } from 'execa';\n${file}`,
      'package.json': PKG,
    };
    const { touchpoints } = await graphOf(repo);
    expect(
      touchpoints.map((t) => t.unknown.includes('control:CL-TYPE'))
    ).toEqual([!isSeen]);
    const [seen, unseen] = code.split(/^(?=\/\/ spawn, )/m);
    expect(run.startsWith('await') ? seen : unseen).toContain(
      run.split('(')[0]
    );
    expect(unseen.replaceAll('\n// ', ' ')).toMatch(
      /cannot see that check, nor one after an await when [^]*could not tell\.$/
    );
  });
});

describe.each([
  ['src/f.cjs', 'commonjs'],
  ['src/f.cjs', 'module'],
  ['src/f.js', 'commonjs'],
  ['src/f.js', 'module'],
  ['src/f.mjs', 'commonjs'],
])('the code for %s in a package of type %s', (file, type) => {
  const hasRequire =
    file.endsWith('.cjs') || (file.endsWith('.js') && type === 'commonjs');
  /** The developer's own function, with the recipe's code before the call. */
  const own = (code: string, call: string, answer: string) =>
    [
      importIn(code) ?? '',
      hasRequire
        ? "const { ask } = require('model');"
        : "import { ask } from 'model';",
      `${hasRequire ? 'exports.f =' : 'export const f ='} async (prompt) => {`,
      code,
      call,
      `return ${answer};`,
      '};',
    ].join('\n');
  /** The import a recipe names, in the form this file can have. */
  const importIn = (code: string) =>
    (hasRequire
      ? /const \{ \w+ \} = require\('.*'\);/
      : /import \{ \w+ \} from '.*';/
    ).exec(code)?.[0];
  const LIBRARIES: Files = {
    'package.json': JSON.stringify({ type, scripts: {} }),
    'node_modules/model/package.json': '{"main":"index.cjs"}',
    'node_modules/model/index.cjs':
      "let calls = 0;\nexports.ask = async (text) => (calls++ ? '{\"a\":\"' + text + '\"}' : 'Sure!');",
    'node_modules/zod/package.json': '{"main":"index.cjs"}',
    'node_modules/zod/index.cjs': `module.exports = require(${JSON.stringify(require.resolve('zod'))});`,
  };
  const place = { class: 'structured-output', file, line: 1 } as const;
  const filesFor = (requirement: string) =>
    solutionFor({ place, requirement, manifests: [{ dir: '', scripts: {} }] })
      .files;
  const run = (files: Files, say: string) =>
    runNode(
      {
        ...LIBRARIES,
        ...files,
        'run.mjs': `import { f } from './${file}';\nfor (const text of ['x', 'y'.repeat(20)])\n  await f(text).then((a) => console.log(${say}), (e) => console.log(e.name, e.message.slice(0, 30)));`,
      },
      'run.mjs'
    ).output;

  it('limits the input', () => {
    const [helper, { code }] = filesFor('LR7-context-budget');
    const text = own(
      code,
      'const answer = await ask(fitToContext(prompt, 4));',
      'answer'
    );
    expect(run({ [helper.path]: helper.code, [file]: text }, 'a')).toBe(
      'Sure!\nError The input is about 5 tokens; t\n'
    );
  });

  it('asks once more', () => {
    const [helper, { code }] = filesFor('LR7-retry');
    const text = own(code, '', 'answer').replace(
      /throw new Error\('Not written yet'\);.*/,
      'return JSON.parse(await ask(prompt));'
    );
    expect(run({ [helper.path]: helper.code, [file]: text }, 'a.a[0]')).toBe(
      'x\ny\n'
    );
  });

  it('checks the answer', () => {
    const [{ code }] = filesFor('CL-TYPE');
    const checked = own(
      `const text = (await ask(prompt)).replace('Sure!', '{"b":1}');\n${code}`,
      '',
      'answer.a[0]'
    ).replace('replaceWithYourFields', 'a');
    const text = checked.replace(/^\/\/ (?=const answer)/m, '');
    expect(run({ [file]: text }, 'a')).toMatch(/^ZodError [^]*\ny\n$/);
  });
});

/** A project with a function in `file` and the starting test of its recipe. */
const withTest = ({
  file,
  type,
  runner,
  form,
}: {
  file: string;
  type: string;
  runner?: string;
  form: 'import' | 'require';
}) => {
  const place = { class: 'text-generation', file, line: 1 } as const;
  const scripts: Record<string, string> = runner ? { test: runner } : {};
  const manifests = [{ dir: '', scripts }];
  const { files } = solutionFor({ place, requirement: 'CL-GATE', manifests });
  const test = files[0];
  const line = new RegExp(`^// (?:or, .*: )?(?=.*${form}.*'\\./f)`, 'm');
  const isRequire = file.endsWith('.cjs') || type === 'commonjs';
  const code = test.code
    .replace(line, '')
    .replace(
      /\n.*throw new Error.*\n/,
      "\n  if ((await ask('x')) !== 'x!') throw new Error('wrong');\n"
    );
  return {
    path: test.path,
    files: {
      'package.json': JSON.stringify({
        type,
        scripts: { test: runner ?? 'npx tsx --test' },
      }),
      [CI]: files.at(-1)!.code,
      [test.path]: code,
      [file]: `const ask = async (q) => q + '!';\n${isRequire ? 'module.exports = { ask };' : 'export { ask };'}\n`,
    },
  };
};

it.each([
  ['src/f.cjs', 'commonjs'],
  ['src/f.cjs', 'module'],
  ['src/f.js', 'commonjs'],
  ['src/f.js', 'module'],
])(
  'the test of %s in a package of type %s runs with the runner it gets',
  async (file, type) => {
    const { path: test, files } = withTest({ file, type, form: 'import' });
    expect(test).toBe('src/f.test.mjs');
    const run = runNode(files, '--test', test);
    expect(run.output).toMatch(/pass 1\n[^]*fail 0\n/);
    const broken = { ...files, [file]: files[file].replace('!', '?') };
    expect(runNode(broken, '--test', test).status).toBe(1);
  }
);

const JEST = path.join(
  path.dirname(require.resolve('jest/package.json')),
  'bin/jest.js'
);

it.each([
  ['src/f.cjs', 'commonjs', 'jest', 'require'],
  ['src/f.js', 'commonjs', 'jest', 'require'],
  ['src/f.js', 'commonjs', 'node --test', 'require'],
  ['src/f.js', 'module', 'node --test', 'import'],
  ['src/f.cjs', 'module', 'node --test', 'import'],
] as const)(
  'the test of %s in a package of type %s runs with its own %s',
  async (file, type, runner, form) => {
    const { path: test, files } = withTest({ file, type, runner, form });
    // Jest before version 30 finds no test that ends in .mjs or .cjs.
    expect(test).toBe('src/f.test.js');
    const usesNode = runner !== 'jest';
    const it =
      form === 'import'
        ? "import { it } from 'node:test';\n"
        : "const { it } = require('node:test');\n";
    const args = usesNode ? ['--test'] : [JEST];
    const withIt = { ...files, [test]: (usesNode ? it : '') + files[test] };
    expect(runNode(withIt, ...args)).toMatchObject({ status: 0 });
    const broken = { ...withIt, [file]: files[file].replace('!', '?') };
    const failed = runNode(broken, ...args);
    expect(failed.status).toBe(1);
    expect(failed.output).toContain('wrong');
  }
);

it.each([
  [undefined, 'import'],
  ['jest', 'require'],
] as const)(
  'closes the gap of a file with require when the runner is %s',
  async (runner, form) => {
    const file = 'src/f.js';
    const { files } = withTest({ file, type: 'commonjs', runner, form });
    const own = {
      'package.json': files['package.json'],
      [file]: `const { generateText } = require('ai');
const { createOpenAI } = require('@ai-sdk/openai');
const local = createOpenAI({ baseURL: 'http://localhost:11434/v1' });
exports.ask = async (prompt) => {
  const { text } = await generateText({ model: local('qwen3:8b'), prompt });
  await fetch('https://x.example', { method: 'POST', body: text });
};
`,
    };
    expect(await gapsIn(own)).toContain(`${file} CL-GATE`);
    const gaps = await gapsIn({ ...files, ...own });
    expect(gaps).not.toContain(`${file} CL-GATE`);
  }
);

describe('beside a page of Next.js', () => {
  const LINE =
    '// Next.js makes a page of every file in its `pages/` folder: put this file outside it and correct its import.';
  /** The files of a recipe that say so in their first line, and the others. */
  const filesFor = (file: string, requirement: string) => {
    const place = {
      class: 'tool-use',
      file,
      line: 9,
      callee: 'streamText',
    } as const;
    const dir = file.startsWith('apps/web/') ? 'apps/web' : '';
    const manifests = [
      { dir, scripts: { test: 'jest' }, packages: ['ai', 'next'] },
    ];
    const { files } = solutionFor({ place, requirement, manifests });
    const [out, rest] = [true, false].map((isOut) =>
      files.filter((f) => (f.code.split('\n')[0] === LINE) === isOut)
    );
    return { out, rest: rest.map((f) => f.path) };
  };

  it.each(['pages/api/', 'src/pages/', 'apps/web/pages/api/'])(
    'says that a new file cannot stay in %s',
    (dir) => {
      const file = `${dir}chat.ts`;
      const test = filesFor(file, 'CL-GATE');
      expect(test.out.map((f) => f.path)).toEqual([`${dir}chat.test.ts`]);
      expect(test.rest).toEqual([CI]);
      const helpers = filesFor(file, 'LR7-retry');
      expect(helpers.out.map((f) => f.path)).toEqual(
        ['repair-tool-call', 'fit-to-context', 'with-retry'].map(
          (name) => `${dir}${name}.ts`
        )
      );
      // The developer's own file stays.
      expect(helpers.rest).toEqual([`${file}:9`]);
      for (const { code } of [...test.out, ...helpers.out])
        expect(code.split('\n')[1]).toContain('If this file exists, keep it');
      expect(filesFor(file, 'CL-EVAL').out).toEqual([]);
    }
  );

  it.each([
    ['app/api/chat/route.ts', ['next']],
    ['src/web-pages/chat.ts', ['next']],
    ['pages/chat.ts', ['ai']],
    ['pages/chat.ts', undefined],
  ])('says nothing for %s in a project with %j', (file, packages) => {
    const place = { class: 'tool-use', file, line: 9 } as const;
    const manifests = [{ dir: '', scripts: {}, ...(packages && { packages }) }];
    for (const requirement of ['CL-GATE', 'LR7-retry'])
      for (const known of [manifests, undefined]) {
        const { files } = solutionFor({ place, requirement, manifests: known });
        expect(files.map((f) => f.code).join()).not.toContain('Next.js');
      }
  });
});

describe('in a project that has files of its own', () => {
  const place = { class: 'text-generation', file: F, line: 1 } as const;
  const own = {
    [F]: POSTED,
    'src/f.test.ts':
      "import { f } from './f';\nit('answers', () => f('', ''));\n",
    '.github/workflows/ci.yml':
      'on: push\njobs:\n  deploy:\n    runs-on: x\n    steps:\n      - run: ./deploy.sh\n',
    'package.json': PKG,
  };

  it('keeps the test and the workflow that are there', async () => {
    const solution = solutionFor({ place, requirement: 'CL-GATE' });
    const built = paste({ repo: own, file: F }, solution);
    expect(built).toMatchObject(own);
    expect(await gapsIn(built)).not.toContain(`${F} CL-GATE`);
  });

  it.each([
    ['src/a/client.ts', 'src/b/client.ts'],
    ['.claude/skills/review/SKILL.md', '.ai/skills/review.md'],
  ])('keeps the eval of %s when %s gets one', async (...files) => {
    const cls = files[0].endsWith('.md') ? 'prompt' : 'text-generation';
    const text = cls === 'prompt' ? PROMPT : call(`${TEXT}\nreturn text;`);
    let repo: Files = { 'package.json': PKG };
    for (const file of files) repo[file] = text;
    const missing = files.map((file) => `${file} CL-EVAL`);
    expect(await gapsIn(repo)).toEqual(expect.arrayContaining(missing));
    for (const file of files) {
      const at = { class: cls, file, line: 1 } as const;
      const solution = solutionFor({ place: at, requirement: 'CL-EVAL' });
      const program = solution.files.find((f) => f.path.endsWith('.mts'))!;
      const written =
        cls === 'prompt'
          ? withPrompt(program.path, file)
          : withOwn(program.path);
      repo = written(paste({ repo, file }, solution));
    }
    const left = await gapsIn(repo);
    expect(left.filter((gap) => missing.includes(gap))).toEqual([]);
  });

  it.each([
    ['src/a.ts', 'src/b.ts'],
    ['src/chat.ts', 'src/chat/index.ts'],
    ['src/\u00fc/client.ts', 'src/\u00f6/client.ts'],
  ])('keeps the measured judge of %s when %s gets one', async (...files) => {
    const text = call(`${TEXT}\nreturn text;`);
    let repo: Files = { 'package.json': PKG };
    for (const file of files) repo[file] = text;
    for (const file of files) {
      const at = { ...place, file };
      const solution = solutionFor({ place: at, requirement: 'CL-JUDGE' });
      repo = withDate(paste({ repo, file }, solution));
      const [judgeFile] = solution.files;
      repo[judgeFile.path.replace('.mts', '-labels.jsonl')] = LABELS;
    }
    const left = await gapsIn(repo);
    expect(left.filter((gap) => gap.endsWith('CL-JUDGE'))).toEqual([]);
    expect(JSON.parse(repo[RECORD]).records).toHaveLength(2);
  });

  it.each([
    ['prompt CL-EVAL', P_NAME],
    ['text-generation CL-JUDGE', 'judge-src--f-answers'],
  ])('says to keep what a person wrote for %s', (pair, name) => {
    const [cls, requirement] = pair.split(' ');
    const file = cls === 'prompt' ? P : F;
    const at = { class: cls as TouchpointClass, file, line: 1 };
    const { files } = solutionFor({ place: at, requirement });
    const { code } = files.find((f) => f.path === `evals/${name}.json`)!;
    expect(code).toMatch(
      /^\/\/ If this file exists, keep it and add to it\. .*no comments\.\n\[/
    );
    expect(jsonIn(code)).toHaveLength(cls === 'prompt' ? 1 : 2);
  });

  it.each([
    'text-generation LR7-context-budget',
    'text-generation LR7-retry',
    'prompt CL-TYPE',
    'prompt CL-GATE',
  ])('says to keep a file that %s shares with another place', (pair) => {
    const [cls, requirement] = pair.split(' ');
    const at = { ...place, class: cls as TouchpointClass };
    const [shared] = solutionFor({ place: at, requirement }).files;
    expect(shared.code.split('\n')[0]).toMatch(
      /^(?:\/\/|#) If this file exists, keep it and add only what is missing\.$/
    );
  });
});

describe('the prompt check', () => {
  const isText = (text: string) => {
    const [, head = ''] = /^\ufeff?---\r?\n([^]*?)\r?\n---/.exec(text) ?? [];
    try {
      const { description } = parseYaml(head) ?? {};
      return typeof description === 'string' && description.trim() !== '';
    } catch {
      return false;
    }
  };
  const verdict = (files: Files, folder = '.ai/skills') => {
    const place = { class: 'prompt', file: P, line: 1 } as const;
    const [check] = solutionFor({ place, requirement: 'CL-TYPE' }).files;
    const repo = { ...files, [check.path]: check.code };
    return runNode(repo, check.path, folder);
  };

  it.each([
    ['a complete prompt', PROMPT],
    ['Windows line ends', PROMPT.replaceAll('\n', '\r\n')],
    ['a quoted description', PROMPT.replace(': b', ': "b"')],
    ['a description below its key', PROMPT.replace(': b', ':\n  b\n  c')],
    ['a quoted one over two lines', PROMPT.replace(': b', ":\n  'b\n  c'")],
    [
      'one below its key with Windows line ends',
      PROMPT.replace(': b', ':\n  b').replaceAll('\n', '\r\n'),
    ],
    [
      'quotes in a quoted one',
      PROMPT.replace(': b', String.raw`: "say \"b\" # 1"`),
    ],
    [
      'an apostrophe in a quoted one',
      PROMPT.replace(': b', ": 'it''s b' # note"),
    ],
    ['an apostrophe in a plain one', PROMPT.replace(': b', ": it's b")],
    ['a byte order mark', `\ufeff${PROMPT}`],
    ['a block', PROMPT.replace(': b', ': >-\n  # b\n\n  when: c')],
    ['a block that starts late', PROMPT.replace(': b', ': |2-\n\n  b')],
    ['an empty line in a quoted one', PROMPT.replace(': b', ': "b\n\n  c"')],
    ['a colon in a quoted one', PROMPT.replace(': b', ': "when: b"')],
    ['a colon in a word', PROMPT.replace(': b', ': see https://b.example')],
    ['a colon in a comment', PROMPT.replace(': b', ': b # when: c')],
    ['a word that starts with null', PROMPT.replace(': b', ': null values')],
    ['a dash in front of a word', PROMPT.replace(': b', ': -b')],
    ['a word that starts with true', PROMPT.replace(': b', ': true or not')],
    ['a number in a text', PROMPT.replace(': b', ': 7 rules')],
    ['a number in quotes', PROMPT.replace(': b', ': "7"')],
    ['a version', PROMPT.replace(': b', ': 1.2.3')],
  ])('accepts %s, as YAML does', (_, text) => {
    expect(isText(text)).toBe(true);
    expect(verdict({ [P]: text })).toEqual({ status: 0, output: '' });
  });

  it.each([
    ['no description', PROMPT.replace('description: b\n', '')],
    ['an empty description', PROMPT.replace(': b', ':')],
    ['an empty quoted description', PROMPT.replace(': b', ": ''")],
    ['no frontmatter', 'Do it.\n'],
    ['a quote that is not closed', PROMPT.replace(': b', ': "b')],
    [
      'one below its key that is not closed',
      PROMPT.replace(': b', ":\n  'b\n  c"),
    ],
    ['a comment below its key', PROMPT.replace(': b', ':\n  # todo')],
    ['a comment for a description', PROMPT.replace(': b', ': # todo')],
    ['a description without a space', PROMPT.replace(': b', ':b')],
  ])('refuses %s and names the file, as YAML does', (_, text) => {
    expect(isText(text)).toBe(false);
    const { status, output } = verdict({ [P]: text });
    expect(status).toBe(1);
    expect(output).toContain(`${P}: description is missing`);
  });

  it.each([
    ...['null', 'NULL', '~', '~ # todo', '[]', '{}', '[b, c]', '|', '>-'],
    ...['|\n\n  \n', 'when: b', 'b when:', '\n  b: c', '\n  - b', '- b'],
    ...['b\n  when: c', '"b" c', '*b', '&b', '!b', '@b', '`b`', '%b', '?'],
    ...['true', 'True', 'FALSE', 'false # todo', '7', '+3', '-1.5', '.5', '1.'],
    ...['1e3', '-2.5E-3', '0x1F', '0o17', '.inf', '-.INF', '.nan', '\n  true'],
  ])('refuses %j as a description, as YAML does', (value) => {
    const text = PROMPT.replace(': b', () => `: ${value}`);
    expect(isText(text)).toBe(false);
    expect(verdict({ [P]: text }).status).toBe(1);
  });

  it('accepts every prompt of this repository', () => {
    const folder = path.join(__dirname, '../../../../../../.ai/skills');
    expect(verdict({}, folder)).toEqual({ status: 0, output: '' });
  });

  it('refuses a folder without prompts, so a wrong path cannot pass', () => {
    expect(verdict({ '.ai/skills/README.md': '# Skills\n' }).status).toBe(1);
  });

  it('reads only SKILL.md in the folder of each skill', () => {
    const files = { [SKILL]: PROMPT, '.claude/skills/review/more.md': 'x' };
    expect(verdict(files, '.claude/skills').status).toBe(0);
    const second = { '.claude/skills/deploy/SKILL.md': 'Do it.\n' };
    const { output } = verdict({ ...files, ...second }, '.claude/skills');
    expect(output).toContain('.claude/skills/deploy/SKILL.md: name is missing');
  });

  it.each([
    ['.claude/skills/x$(touch LIVE)/SKILL.md', true],
    ['.claude/skills/x;touch LIVE;/SKILL.md', true],
    ['.claude/skills/my skill/SKILL.md', true],
    ['.ai/x$(touch LIVE)-skills/a.md', false],
    ['.ai/my team-skills/a.md', false],
    ['.ai/\u00e9quipe-\u6a21\u578b-skills/a.md', true],
    // The same letter as two signs.
    ['.ai/e\u0301quipe-skills/a.md', true],
  ])('never lets a shell read %s as a command', async (file, hasCommand) => {
    const repo = { [file]: PROMPT, 'package.json': PKG };
    const place = { class: 'prompt', file, line: 1 } as const;
    const solution = solutionFor({ place, requirement: 'CL-TYPE' });
    const row = { cls: 'prompt', requirement: 'CL-TYPE', file, repo } as const;
    const built = paste(row, solution);
    const command = JSON.parse(built['package.json']).scripts[
      'validate:prompts'
    ];
    expect(command !== undefined).toBe(hasCommand);
    expect(solution.files[1].code).not.toContain('LIVE');
    if (!hasCommand) return;
    expect(await gapsIn(built)).not.toContain(`${file} CL-TYPE`);
    const run = `import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
execSync(${JSON.stringify(command)});
console.log(existsSync('LIVE'));`;
    expect(runNode({ ...built, 'run.mjs': run }, 'run.mjs')).toEqual({
      status: 0,
      output: 'false\n',
    });
  });
});

describe('the starting test', () => {
  const filesFor = (file: string, requirement = 'CL-GATE') => {
    const place = { class: 'agent-cli', file, line: 1 } as const;
    return solutionFor({ place, requirement }).files;
  };

  it.each(['CL-GATE', 'CL-EVAL'])(
    'says for %s what a person has to know who never did this',
    (requirement) => {
      const [{ code }] = filesFor(F, requirement);
      expect(code).toMatch(/^\/\/ If this file exists/);
      // Without the marks, as one line.
      const says = code.replace(/\n\/\/ /g, ' ');
      expect(says).toContain(
        'Is the call in main, outside of any function, or in a function that gives nothing back? Then first move it'
      );
      expect(says.includes('A test asks no real model')).toBe(
        requirement === 'CL-GATE'
      );
      expect(says).toContain('Where it says "ask", put the name of your own');
    }
  );

  it.each(['CL-GATE', 'CL-EVAL'])(
    'says for %s whether the code does its work for real',
    (requirement) => {
      const says = filesFor(F, requirement)[0].code.replace(/\n\/\/ /g, ' ');
      expect(
        says.includes(
          'An eval asks the real model through your own function. Does that function also save or send something? Then the eval does it too: call only the part that asks the model.'
        )
      ).toBe(requirement === 'CL-EVAL');
    }
  );

  it('fails on its own line until someone writes the check', () => {
    const it = 'globalThis.it = (_, test) => test();\n';
    const run = runNode({ 't.mjs': it + filesFor(F)[0].code }, 't.mjs');
    expect(run.status).toBe(1);
    expect(run.output).toContain('Error: Not written yet');
  });

  it.each([
    ['src/f.ts', 'src/f.test.ts', './f'],
    ['app/chat/View.tsx', 'app/chat/View.test.tsx', './View'],
    ['lib/a.mts', 'lib/a.test.mts', './a.mjs'],
    ['lib/a.js', 'lib/a.test.js', './a.js'],
    ['lib/a.cjs', 'lib/a.test.js', './a.cjs'],
    ['main.ts', 'main.test.ts', './main'],
  ])('sits next to %s and imports it', (file, test, from) => {
    const [first] = filesFor(file);
    expect(first.path).toBe(test);
    expect(first.code).toContain(`from '${from}';`);
  });
});

it.each([
  ['src/f.ts', true],
  ['src/f.tsx', true],
  // Their imports have an ending already.
  ['src/f.mts', false],
  ['src/f.js', false],
  ['src/f.cjs', false],
])('says when an import in %s needs an ending', (file, isSaid) => {
  const place = { class: 'text-generation', file, line: 1 } as const;
  const lastOf = (requirement: string, at: number) =>
    solutionFor({ place, requirement }).files.at(at)!.code;
  const NOTE =
    /^\/\/ (?:Needs: )?import .* from '\.\/.*';\n\/\/ If your imports end in \.js or \.ts, end this one in the same way\.$/m;
  for (const code of [
    lastOf('LR7-context-budget', -1),
    lastOf('LR7-retry', -1),
    lastOf('CL-GATE', 0),
  ])
    expect(NOTE.test(code)).toBe(isSaid);
  // A package keeps its name.
  expect(lastOf('CL-TYPE', 0)).not.toContain('If your imports');
});

it.each([
  ['LR7-context-budget', "fitToContext('short', 10)"],
  ['LR7-retry', "await withRetry(async () => 'short')"],
])(
  'says for %s how node finds the helper of a file that it starts itself',
  (requirement, use) => {
    const file = 'evals/judge.mts';
    const place = { class: 'structured-output', file, line: 1 } as const;
    const [helper, { code }] = solutionFor({ place, requirement }).files;
    const [, needs, from, ending] =
      /^\/\/ Needs: (import .* from '(.*)\.mjs';)\n\/\/ Does node start this file itself, without a build\? Then end this one in (\.mts)\.$/m.exec(
        code
      )!;
    const run = (line: string) =>
      runNode(
        {
          [helper.path]: helper.code,
          [file]: `${line}\nconsole.log(${use});\n`,
        },
        file
      );
    expect(run(needs).output).toContain('ERR_MODULE_NOT_FOUND');
    const line = needs.replace(`${from}.mjs`, from + ending);
    expect(run(line)).toEqual({ status: 0, output: 'short\n' });
  }
);

/** The first file of a recipe for `src/f.ts`, used by a small program. */
function runHelper(requirement: string, program: string) {
  const place = { class: 'text-generation', file: F, line: 1 } as const;
  const [helper] = solutionFor({ place, requirement }).files;
  const files = { [helper.path]: helper.code, 'src/run.ts': program };
  return runNode(files, 'src/run.ts');
}

it('refuses an input over the limit and gives the others back unchanged', () => {
  const { status, output } = runHelper(
    'LR7-context-budget',
    `import { fitToContext } from './fit-to-context.ts';
const input = { prompt: 'x'.repeat(4000) };
console.log(fitToContext(input, 2000) === input);
fitToContext(input, 500);`
  );
  expect(output).toMatch(/^true\n/);
  expect(output).toContain('about 1004 tokens; the limit is 500');
  expect(status).toBe(1);
});

it.each([
  ['a long prompt', "'x'.repeat(2004)", 'about 501 tokens'],
  [
    'messages, counted together',
    "[1, 2].map(() => ({ content: 'x'.repeat(1100) }))",
    'about 558 tokens',
  ],
  [
    'texts to embed, counted one by one',
    "['x'.repeat(1100), 'x'.repeat(1100)]",
    'fits',
  ],
  ['a long text among them', "['x', 'x'.repeat(2004)]", 'about 501 tokens'],
])('holds a limit of 500 tokens for %s', (_, input, expected) => {
  const { output } = runHelper(
    'LR7-context-budget',
    `import { fitToContext } from './fit-to-context.ts';
const input = ${input};
try {
  console.log(fitToContext(input, 500) === input ? 'fits' : 'changed');
} catch (error) {
  console.log(error.message);
}`
  );
  expect(output).toContain(expected);
});

// A system text from elsewhere can be as long as an input.
it('names a limit for each text of a call that the report asks about', async () => {
  const place = { class: 'text-generation', file: F, line: 1 } as const;
  const requirement = 'LR7-context-budget';
  const { code } = solutionFor({ place, requirement }).files.at(-1)!;
  const lines = [...code.matchAll(/^\/\/ {3}((\w+): fitToContext\(.*\)),$/gm)];
  const own = 'return generateText({ model, system, prompt });';
  const limited = lines.reduce(
    (text, [, line, key]) =>
      text.replace(new RegExp(` ${key}(?=[, ])`), ` ${line}`),
    own
  );
  const repo = (body: string) => ({ [F]: call(body), 'package.json': PKG });
  expect(await verdictOf(repo(own), requirement)).toBe('missing');
  expect(await verdictOf(repo(limited), requirement)).toBe('closed');
});

it.each([
  ['a bad answer, then a good one', "['Sure!', '7']", 'gives 7 after 2'],
  ['two bad answers', "['Sure!', 'Yes!', '7']", 'throws SyntaxError after 2'],
  ['an error of the server', "[new Error('429'), '7']", 'gives 7 after 2'],
])('asks once more after every failure: %s', (_, answers, expected) => {
  const { output } = runHelper(
    'LR7-retry',
    `import { withRetry } from './with-retry.ts';
const answers = ${answers};
let calls = 0;
const ask = async () => {
  const answer = answers[calls++];
  if (answer instanceof Error) throw answer;
  return JSON.parse(answer);
};
await withRetry(ask).then(
  (value) => console.log('gives', value, 'after', calls),
  (error) => console.log('throws', error.name, 'after', calls)
);`
  );
  expect(output.trim()).toBe(expected);
});

const TOOL_CALLED = { type: 'tool-call', toolCallId: '1', toolName: 'read' };
/** The parts of a stream that gives `text`. */
const textParts = (text: string) => [
  { type: 'text-start', id: '1' },
  { type: 'text-delta', id: '1', delta: text },
  { type: 'text-end', id: '1' },
];

/** Runs `program` with the real AI SDK. Its `model` gives the next of `streams`
 * for a call that streams (null: the request fails), else the next of `says`; `ran` counts the tool runs. */
function runWithAi(
  {
    files,
    streams = [],
    says = [],
  }: {
    files: Files;
    streams?: (object[] | null)[];
    says?: (string | object)[];
  },
  program: string
) {
  const lib = path.dirname(require.resolve('ai/package.json'));
  const at = (file: string) => JSON.stringify(pathToFileURL(file));
  return runNode(
    {
      ...files,
      'node_modules/ai/package.json': '{"type":"module","main":"index.js"}',
      'node_modules/ai/index.js': `export * from ${at(path.join(lib, 'dist/index.js'))};`,
      'node_modules/zod/package.json': '{"type":"module","main":"index.js"}',
      'node_modules/zod/index.js': `export { z } from ${at(require.resolve('zod'))};`,
      'run.mts': `import { convertArrayToReadableStream, MockLanguageModelV4 } from ${at(path.join(lib, 'dist/test/index.js'))};
import { tool } from 'ai';
import { z } from 'zod';
const streams = ${JSON.stringify(streams)};
const says = ${JSON.stringify(says)};
const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
const model = new MockLanguageModelV4({
  doStream: async () => {
    const parts = streams.shift();
    if (!parts) throw new Error('refused');
    const finish = { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage };
    return { stream: convertArrayToReadableStream([{ type: 'stream-start', warnings: [] }, ...parts, finish]) };
  },
  doGenerate: async () => {
    const part = says.shift();
    return {
      content: [typeof part === 'string' ? { type: 'text', text: part } : part],
      finishReason: { unified: 'stop', raw: undefined },
      usage,
      warnings: [],
    };
  },
});
let ran = 0;
const execute = async () => (ran += 1);
const tools = { read: tool({ inputSchema: z.object({ a: z.string() }), execute }) };
${program}`,
    },
    'run.mts'
  );
}

describe('the check of an answer that streams', () => {
  /** The recipe in a function of the developer, with its field named. */
  const checked = ([cls, own]: (typeof STREAMS)[number], file: string) => {
    const callee = /stream\w+/.exec(own)![0];
    const place = { class: cls, file, line: 1, callee };
    const [{ code }] = solutionFor({ place, requirement: 'CL-TYPE' }).files;
    const result = cls === 'tool-use' ? 'args' : 'answer';
    const text = `import { Output, streamObject, streamText } from 'ai';
import { z } from 'zod';
export async function f({ model, tools, prompt }) {
${own.replace('tools: {}', 'tools')}
${code.replace('replaceWithYourFields', 'a').replace(/^\/\/ (?=const |for )/gm, '')}
return ${result};
}
`;
    return { [file]: text };
  };

  it.each(STREAMS)('lets only a right one through: %s, %s', (...row) => {
    const isTool = row[0] === 'tool-use';
    const outcome = (input: string) => {
      const parts = isTool ? [{ ...TOOL_CALLED, input }] : textParts(input);
      const { output } = runWithAi(
        { files: checked(row, 'src/f.mjs'), streams: [parts] },
        `import { f } from './src/f.mjs';
await f({ model, tools, prompt: 'x' }).then(
  (value) => console.log('gives', JSON.stringify(value), ran),
  (error) => console.log('throws', error.name, ran)
);`
      );
      return /^(?:gives|throws) .*/m.exec(output)?.[0];
    };
    expect(outcome('{"a":"x"}')).toBe(`gives {"a":"x"} ${isTool ? 1 : 0}`);
    // The SDK itself runs no tool whose input does not fit.
    expect(outcome('{"a":7}')).toBe('throws ZodError 0');
  });

  it.each([
    [
      'tool-use',
      'streamText({ model, tools: {}, prompt })',
      'inputSchema',
      'could not tell',
    ],
    [
      'text-generation',
      'streamText({ model, prompt })',
      'whole answer',
      'could not tell',
    ],
    [
      'structured-output',
      'streamText({ model, output: Output.json(), prompt })',
      'whole answer',
      'missing',
    ],
    [
      'structured-output',
      "streamObject({ model, output: 'no-schema', prompt })",
      'whole answer',
      'missing',
    ],
    [
      'tool-use',
      "client.chat.completions.stream({ model: 'qwen3:8b', tools: [], messages: [] })",
      'before the tool runs',
      'could not tell',
    ],
  ] as const)(
    'says what to do where a function gives the stream on: %s, %s',
    async (cls, own, instead, verdict) => {
      const repo = { [F]: call(`return ${own};`), 'package.json': PKG };
      expect(await verdictOf(repo, 'CL-TYPE')).toBe(verdict);
      const [place] = (await graphOf(repo)).touchpoints;
      expect(place.class).toBe(cls);
      const [{ code }] = solutionFor({ place, requirement: 'CL-TYPE' }).files;
      expect(code).toMatch(/^\/\/ Does this function give the stream on /m);
      expect(code).toContain(instead);
      // Neither "missing" nor "could not tell" is promised to end.
      expect(code).toContain('goes on saying the same about this check');
    }
  );

  it('says nothing about streams to a call that does not stream', () => {
    for (const cls of ['tool-use', 'text-generation'] as const) {
      const place = { class: cls, file: F, line: 1, callee: 'generateText' };
      const [{ code }] = solutionFor({ place, requirement: 'CL-TYPE' }).files;
      expect(code).not.toMatch(/stream|await/);
    }
  });
});

describe('the retry of an answer that streams', () => {
  const filesFor = (callee: string, file = F) => {
    const place = {
      class: 'structured-output',
      file,
      line: 1,
      callee,
    } as const;
    return solutionFor({ place, requirement: 'LR7-retry' }).files;
  };
  const OBJECT = 'streamObject({ model, schema, prompt })';
  const OUTPUT_OF =
    'streamText({ model, output: Output.object({ schema }), prompt, onError() {} })';
  const [GOOD, BAD] = ['{"a":"x"}', '{"a":7}'].map(textParts);

  it.each([
    [OBJECT, 'a good answer', [GOOD], 'gives {"a":"x"} after 1'],
    [
      OBJECT,
      'a bad one, then a good one',
      [BAD, GOOD],
      'gives {"a":"x"} after 2',
    ],
    [
      OBJECT,
      'two bad ones',
      [BAD, BAD, GOOD],
      'throws AI_NoObjectGeneratedError after 2',
    ],
    [OBJECT, 'a request that fails', [null, GOOD], 'gives {"a":"x"} after 2'],
    [OUTPUT_OF, 'a good answer', [GOOD], 'gives {"a":"x"} after 1'],
    [
      OUTPUT_OF,
      'a bad one, then a good one',
      [BAD, GOOD],
      'gives {"a":"x"} after 2',
    ],
    [
      OUTPUT_OF,
      'two bad ones',
      [BAD, BAD, GOOD],
      'throws AI_NoObjectGeneratedError after 2',
    ],
    [
      OUTPUT_OF,
      'a request that fails',
      [null, GOOD],
      'gives {"a":"x"} after 2',
    ],
  ])('asks %s again for %s: %s', (own, _, streams, expected) => {
    const [helper, { code }] = filesFor(streamIn(own)!, 'src/f.mjs');
    const inPlace = code
      .replace(
        /throw new Error\('Not written yet'\);.*/,
        `const result = ${own};`
      )
      .replace(/^ {2}\/\/ (?=for |return )/gm, '');
    const { output } = runWithAi(
      {
        files: {
          [helper.path]: helper.code,
          'src/f.mjs': `import { Output, streamObject, streamText } from 'ai';
import { z } from 'zod';
import { withRetry } from './with-retry.mjs';
export async function f(model, prompt) {
  const schema = z.object({ a: z.string() });
  ${inPlace}
  return answer;
}
`,
        },
        streams,
      },
      `import { f } from './src/f.mjs';
await f(model, 'x').then(
  (value) => console.log('gives', JSON.stringify(value), 'after', model.doStreamCalls.length),
  (error) => console.log('throws', error.name, 'after', model.doStreamCalls.length)
);`
    );
    expect(/^(?:gives|throws) .*/m.exec(output)?.[0]).toBe(expected);
  });

  it.each(['streamText', 'streamObject', 'models.generateContentStream'])(
    'says first for which stream it is, and what to do for another one: %s',
    (callee) => {
      const [helper, { code }] = filesFor(callee);
      expect(code).toMatch(
        /^\/\/ Only for an answer that nobody reads while it comes: /
      );
      expect(code).toMatch(
        /second call that does not stream\. [^]*goes on saying the same about this check\./
      );
      expect(helper.code).toMatch(/also when only the request failed/);
    }
  );

  it('says first that the other recipe is for a call that does not stream', () => {
    // The option `stream` of an OpenAI call is not in its name.
    const { code } = filesFor('chat.completions.create').at(-1)!;
    expect(code).toMatch(/^\/\/ For a call that does not stream: /);
  });
});

describe('the retry and the check of one call', () => {
  const partsOf = (cls: TouchpointClass, requirement: string, file: string) =>
    solutionFor({
      place: { class: cls, file, line: 1, callee: 'generateText' },
      requirement,
    }).files;
  const codeOf = (cls: TouchpointClass, requirement: string, file = F) =>
    partsOf(cls, requirement, file).at(-1)!.code;
  const CHECK = codeOf('tool-use', 'CL-TYPE')
    .replace('replaceWithYourFields: z.string()', 'a: z.string().min(1)')
    .replace(/^\/\/ (?=const )/gm, '');
  /** A tool call with both recipes, the check inside the callback or after it. */
  const both = (isInside: boolean, own: string, file = F) => {
    const retry = codeOf('tool-use', 'LR7-retry', file)
      .replace(/throw new Error\('Not written yet'\);.*/, own)
      .replace(/^ {2}\/\/ (?=const |if |return )/gm, '');
    return isInside
      ? `${retry.replace('return result;', () => `${CHECK}\nreturn args;`)}\nreturn answer;`
      : `${retry}\n${CHECK.replace('result.', 'answer.')}\nreturn args;`;
  };

  it.each([
    [true, 'gives {"a":"x"} after 2'],
    [false, 'throws ZodError after 1'],
  ])(
    'asks again for wrong arguments when the check is inside: %s',
    (isInside, expected) => {
      const file = 'src/f.mjs';
      const [helper] = partsOf('tool-use', 'LR7-retry', file);
      const own =
        'const result = await generateText({ model, tools, prompt });';
      const { output } = runWithAi(
        {
          files: {
            [helper.path]: helper.code,
            [file]: `import { generateText } from 'ai';
import { z } from 'zod';
import { withRetry } from './with-retry.mjs';
export async function f({ model, tools, prompt }) {
${both(isInside, own, file)}
}
`,
          },
          says: ['{"a":""}', '{"a":"x"}'].map((input) => ({
            ...TOOL_CALLED,
            input,
          })),
        },
        `import { f } from './src/f.mjs';
await f({ model, tools, prompt: 'x' }).then(
  (value) => console.log('gives', JSON.stringify(value), 'after', model.doGenerateCalls.length),
  (error) => console.log('throws', error.name, 'after', model.doGenerateCalls.length)
);`
      );
      expect(/^(?:gives|throws) .*/m.exec(output)?.[0]).toBe(expected);
    }
  );

  it.each([true, false])(
    'is seen by the report when the check is inside: %s',
    async (isInside) => {
      const own =
        'const result = await generateText({ model, tools: {}, prompt });';
      const repo = { [F]: call(both(isInside, own)), 'package.json': PKG };
      expect(await verdictOf(repo, 'LR7-retry')).toBe('closed');
      expect(await verdictOf(repo, 'CL-TYPE')).toBe('closed');
      const [helper] = partsOf('tool-use', 'LR7-retry', F);
      const typed = {
        ...withHelper(repo),
        [helper.path]: helper.code,
        'openai.d.ts': OPENAI,
      };
      expect(typeErrors([typed])).toEqual([]);
    }
  );

  it('is told by both recipes', () => {
    for (const [cls, result, inside] of [
      [
        'tool-use',
        'args',
        /check their arguments [^]* in here too, and return them/,
      ],
      ['structured-output', 'answer', / in here [^]* check its answer: /],
    ] as const) {
      expect(codeOf(cls, 'CL-TYPE').replaceAll('\n// ', ' ')).toContain(
        `Is this call inside withRetry? Then the check stands in there too, and the callback returns "${result}"`
      );
      const retry = codeOf(cls, 'LR7-retry').replace(/\n *\/\/ /g, ' ');
      expect(retry).toMatch(inside);
    }
  });
});

describe('the retry of a tool call', () => {
  const codeFor = (callee?: string) => {
    const place = { class: 'tool-use', file: F, line: 1, callee } as const;
    return solutionFor({ place, requirement: 'LR7-retry' }).files;
  };

  // The option `stream` of an OpenAI call is not in its name.
  it.each([undefined, 'generateText', 'chat.completions.create'])(
    'says first that it is for a call that does not stream: %s',
    (callee) => {
      const code = codeFor(callee).at(-1)!.code;
      expect(code.split('\n')[0]).toMatch(
        /^\/\/ For a call that does not stream/
      );
    }
  );

  it.each(['chat.completions.stream', 'models.generateContentStream'])(
    'says in words what to do for %s, which has no repair',
    (callee) => {
      const files = codeFor(callee);
      expect(files.map((f) => f.path)).toEqual([`${F}:1`]);
      expect(files[0].code).toMatch(/^\/\/ A stream cannot be asked again/);
      expect(files[0].code).not.toMatch(/^(?!\/\/)/m);
    }
  );

  it('says that the report does not see the second call of those words', async () => {
    const own = (method: string) =>
      `client.chat.completions.${method}({ model: 'qwen3:8b', tools: [], messages: [{ role: 'user', content: prompt }] })`;
    const repo = {
      [F]: call(
        `const seen = ${own('stream')};\nreturn withRetry(() => ${own('create')});`
      ),
      'package.json': PKG,
    };
    const { gaps } = await graphOf(repo);
    const left = gaps.filter((g) => g.requirement === 'LR7-retry');
    expect(left.map((g) => g.touchpointId)).toEqual([
      `${F}#chat.completions.stream:1`,
    ]);
    const [{ code }] = codeFor('chat.completions.stream');
    expect(code).toMatch(
      /does not see [^]*goes on saying the same about this check\.$/
    );
  });

  it.each([
    ['src/f.mjs', 'the right input', ['{"a":"x"}'], '{"a":"x"} undefined'],
    ['src/f.cjs', 'the right input', ['{"a":"x"}'], '{"a":"x"} undefined'],
    [
      'src/f.mjs',
      'a wrong one, then the right one',
      ['{"a":8}', '{"a":"x"}'],
      '{"a":"x"} undefined',
    ],
    ['src/f.mjs', 'only wrong ones', ['{"a":8}', '{"a":9}'], '{"a":7} true'],
  ])(
    'repairs the call in the stream of %s with %s',
    (file, _, says, expected) => {
      const place = { class: 'tool-use', file, line: 1, callee: 'streamText' };
      const helpers = solutionFor({
        place: place as Parameters<typeof solutionFor>[0]['place'],
        requirement: 'LR7-retry',
      }).files.slice(0, -1);
      const { output } = runWithAi(
        {
          files: Object.fromEntries(helpers.map((f) => [f.path, f.code])),
          streams: [[{ ...TOOL_CALLED, input: '{"a":7}' }]],
          says,
        },
        `import { streamText } from 'ai';
import { repairWith } from './${helpers[0].path}';
const { toolCalls } = streamText({ model, tools, prompt: 'x', repairToolCall: repairWith(model) });
const [{ input, invalid }] = await toolCalls;
console.log(JSON.stringify(input), invalid);`
      );
      expect(output.trim()).toBe(expected);
    }
  );
});

/** The name of the eval or the judge of `file`: that of its program and of its
 * command. */
const nameFor = (file: string, requirement = 'CL-EVAL') => {
  const cls = file.endsWith('.md') ? 'prompt' : 'text-generation';
  const place = { class: cls, file, line: 1 } as const;
  const { files } = solutionFor({ place, requirement });
  const program = files.find((f) => f.path.endsWith('.mts'))!;
  const { name } = path.posix.parse(program.path);
  const { scripts } = JSON.parse(withScripts(PKG, files.at(-1)!.code));
  expect(scripts[`${name}:eval`]).toMatch(
    new RegExp(`^(?:node|npx tsx) evals/${name}\\.mts$`)
  );
  return name;
};

it.each([
  ['src/client.ts', 'src--client'],
  ['src/chat/index.ts', 'src--chat--index'],
  ['src/a-b.v2.ts', 'src--a-b.v2'],
  ['app/.well-known/route.ts', 'app--.well-known--route'],
  ['src/\u00fc/\u6a21\u578b.ts', 'src--\u00fc--\u6a21\u578b'],
  ['main.ts', 'main'],
  // Something had to go, so a short hash of the whole path follows.
  [SKILL, 'claude--skills--review--SKILL-#'],
  [
    '.claude/skills/x$(touch LIVE)/SKILL.md',
    'claude--skills--xtouchLIVE--SKILL-#',
  ],
  ['app/(shop)/[...id]/route.ts', 'app--shop--...id--route-#'],
  ['$().ts', 'call-#'],
  ['-f.ts', 'f-#'],
  ['$/f.ts', 'f-#'],
])('calls the eval of %s %s, in its files and its command', (file, name) => {
  expect(nameFor(file).replace(/-[0-9a-f]{8}$/, '-#')).toBe(name);
});

it('gives no two paths the same name', () => {
  const files = [
    ...['src/chat.ts', 'src/chat/index.ts', 'src/a-b.ts', 'src/a/b.ts'],
    ...['src/client.ts', 'src/\u00fc/client.ts', 'src/\u00f6/client.ts'],
    ...['app/blog/[slug]/route.ts', 'app/blog/slug/route.ts'],
    ...['app/(chat)/api/route.ts', 'app/chat/api/route.ts'],
    ...['a--b.ts', 'a/b.ts', 'a-/b.ts', 'a/-b.ts', 'a---b.ts'],
    ...['.ai/x.ts', 'ai/x.ts', '-ai/x.ts', '$.ts', '(.ts', 'call.ts'],
    ...['judge-src/f.ts', 'judge-src--f.ts'],
  ];
  const names = [nameFor(F, 'CL-JUDGE'), ...files.map((file) => nameFor(file))];
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  // Their recipes say to keep the file that is there.
  expect(nameFor('src/chat.tsx')).toBe(nameFor('src/chat.ts'));
});

describe('the eval of a prompt', () => {
  /** The pasted eval, with a stand-in for the model that always gives `says`. */
  const evalWith = ({
    says,
    cases,
    model = ['stand-in'],
    isDone = true,
  }: {
    says: string;
    cases?: object[];
    model?: string[];
    isDone?: boolean;
  }) => {
    const place = { class: 'prompt', file: P, line: 1 } as const;
    const { files } = solutionFor({ place, requirement: 'CL-EVAL' });
    const pasted: Files = {
      [P]: PROMPT,
      ...Object.fromEntries(files.map((f) => [f.path, f.code])),
      'package.json': PKG,
      'node_modules/ai/package.json': '{"type":"module","main":"index.js"}',
      'node_modules/ai/says.txt': says,
      'node_modules/ai/index.js':
        "import { readFileSync } from 'node:fs';\nconst text = readFileSync(new URL('says.txt', import.meta.url), 'utf8');\nexport const generateText = async () => ({ text });\n",
    };
    const program = `evals/${P_NAME}.mts`;
    const written = isDone
      ? withPrompt(program, P)(pasted)
      : { ...pasted, [program]: NAME(P)(pasted[program]) };
    return runNode(
      cases
        ? { ...written, [`evals/${P_NAME}.json`]: JSON.stringify(cases) }
        : pasted,
      program,
      ...model
    );
  };
  const one = {
    id: 'price',
    input: 'What does it cost?',
    must: ['9 euro'],
    mustNot: ['free'],
    good: 'It costs 9 euro.',
    bad: 'It is free.',
  };

  it('stops until someone has written the cases', () => {
    const cases = [one, one, one];
    for (const { status, output } of [
      evalWith({ says: 'x' }),
      // The prompt has its name, and the line that stops is still there.
      evalWith({ says: one.good, cases, isDone: false }),
    ]) {
      expect(status).toBe(1);
      expect(output).toContain('Error: Not written yet');
    }
  });

  it('asks for the model when the command names none', () => {
    const { output } = evalWith({
      says: one.good,
      cases: [one, one, one],
      model: [],
    });
    expect(output).toContain(`npm run ${P_NAME}:eval -- <model id>`);
  });

  it('asks for at least 3 cases', () => {
    const { status, output } = evalWith({ says: one.good, cases: [one] });
    expect(status).toBe(1);
    expect(output).toContain('at least 3 cases');
  });

  it('passes on right answers and fails on wrong ones', () => {
    const cases = [one, one, one];
    const right = evalWith({ says: 'That is 9 EURO.', cases });
    expect(right).toEqual({ status: 0, output: 'PASS price\n'.repeat(3) });
    const wrong = evalWith({ says: 'For you it is free.', cases });
    expect(wrong).toEqual({ status: 1, output: 'FAIL price\n'.repeat(3) });
  });

  it('refuses a case whose checks accept the bad answer', () => {
    const { status, output } = evalWith({
      says: one.good,
      cases: [one, one, { ...one, bad: 'Also 9 euro.' }],
    });
    expect(status).toBe(1);
    expect(output).toContain('do not tell good from bad');
  });
});

it.each([
  ['src/f.ts', '../src/f.js'],
  ['src/View.tsx', '../src/View.js'],
  ['src/f.mts', '../src/f.mjs'],
  ['src/f.js', '../src/f.js'],
  ['src/f.mjs', '../src/f.mjs'],
])('the eval of %s imports it with the ending Node asks for', (file, from) => {
  const place = { class: 'text-generation', file, line: 1 } as const;
  const [evalFile] = solutionFor({ place, requirement: 'CL-EVAL' }).files;
  expect(evalFile.code).toContain(`import { ask } from '${from}';`);
});

it.each([
  ['nothing written', null, 'Error: Not written yet'],
  [
    'the right answers',
    'known answer, has to say, right answer',
    'PASS a known question\nPASS',
  ],
  ['a wrong answer', 'no idea', 'FAIL a known question\nFAIL'],
])('the eval of a call with %s', (_, says, expected) => {
  const place = { class: 'text-generation', file: F, line: 1 } as const;
  const [evalFile] = solutionFor({ place, requirement: 'CL-EVAL' }).files;
  const code = says
    ? evalFile.code.replace(/throw new Error\(.*\);/, `return '${says}';`)
    : evalFile.code;
  const { status, output } = runNode({ 'evals/f.mts': code }, 'evals/f.mts');
  expect(output).toContain(expected);
  expect(status).toBe(says?.includes('known answer') ? 0 : 1);
});

describe('the judge', () => {
  const place = { class: 'text-generation', file: F, line: 1 } as const;
  const filesOf = () => {
    const { files } = solutionFor({ place, requirement: 'CL-JUDGE' });
    return Object.fromEntries(files.map((f) => [f.path, f.code]));
  };
  /** Runs the judge on `marked` answers; its stand-in model likes "good". It
   * asks Claude, for which `hasKey` sets a key, or `local` in Ollama. */
  const judge = (
    marked: object[],
    {
      local,
      hasKey = local === undefined,
    }: { local?: string; hasKey?: boolean } = {}
  ) =>
    runNode(
      {
        ...filesOf(),
        'package.json': PKG,
        'evals/judge-src--f-answers.json': JSON.stringify(marked),
        'node_modules/ai/index.mjs':
          'let calls = 0;\nexport const Output = { object: () => 0 };\nexport const generateText = async ({ model, prompt }) => {\n  calls += 1;\n  if (calls === 1) console.log("asks", model, prompt);\n  // The SDK throws for a bad answer where it is read.\n  const isBad = prompt.includes("badly once") && calls === 1;\n  return { get output() { if (isBad) throw new Error("bad shape"); return { good: prompt.split("Answer:")[1].includes("good") }; } };\n};',
        'node_modules/ai/package.json': '{"main":"index.mjs"}',
        'node_modules/zod/index.mjs':
          'export const z = { object: () => 0, string: () => 0, boolean: () => 0 };',
        'node_modules/zod/package.json': '{"main":"index.mjs"}',
        'node_modules/@ai-sdk/anthropic/index.mjs':
          'export const anthropic = (id) => `Claude ${id}`;',
        'node_modules/@ai-sdk/anthropic/package.json': '{"main":"index.mjs"}',
        'node_modules/@ai-sdk/openai/index.mjs':
          'export const createOpenAI = ({ baseURL }) => ({ chat: (id) => `${id} at ${baseURL}` });',
        'node_modules/@ai-sdk/openai/package.json': '{"main":"index.mjs"}',
        'run.mjs':
          `${hasKey ? "process.env.ANTHROPIC_API_KEY = 'k';" : 'delete process.env.ANTHROPIC_API_KEY;'}\n` +
          "import { readFileSync } from 'node:fs';\nawait import('./evals/judge-src--f.mts');\nconsole.log(readFileSync('evals/judge-src--f-labels.jsonl', 'utf8'));",
      },
      'run.mjs',
      ...(local === undefined ? [] : [local])
    );
  const answers = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${i}`,
      question: 'q',
      answer: i % 2 ? 'bad' : 'good',
      human: i % 2 === 0,
    }));

  it('stops when a person has marked fewer than 20 answers', () => {
    const { status, output } = judge(answers(19));
    expect(status).toBe(1);
    expect(output).toContain('at least 20 real answers');
  });

  it('stops when too few of the answers are bad, or two have one id', () => {
    const [first, ...others] = answers(20);
    const few = others.map((a, i) => ({ ...a, human: i > 1 }));
    const twoAreBad = judge([first, ...few]);
    expect(twoAreBad.status).toBe(1);
    expect(twoAreBad.output).toContain('3 or more good, 3 or more bad');
    const sameId = judge([first, ...others.map((a) => ({ ...a, id: '1' }))]);
    expect(sameId.status).toBe(1);
    expect(sameId.output).toContain('Give each answer its own id');
  });

  it('writes one label per run of each answer and says how often they agree', () => {
    const { status, output } = judge(answers(20));
    expect(status).toBe(0);
    expect(output).toContain('agrees with the person on 20 of 20');
    expect(output).toContain('says the same in all 3 runs for 20');
    for (const run of [1, 2, 3])
      expect(output).toContain(
        `{"id":"1","run":${run},"human":false,"judge":false}`
      );
  });

  it('asks Claude with a key, and a model in Ollama that is named', () => {
    const claude = judge(answers(20));
    expect(claude.output).toContain(`asks Claude ${MODELS.CLAUDE} `);
    // A local model does not see the shape, so the text has to explain it.
    expect(claude.output).toContain('Set "good" to true when');
    expect(claude.output).toContain(`Set modelId to ${MODELS.CLAUDE} and`);
    for (const hasKey of [true, false]) {
      const { status, output } = judge(answers(20), {
        local: 'small:4b',
        hasKey,
      });
      expect(status).toBe(0);
      expect(output).toContain('asks small:4b at http://localhost:11434/v1 ');
      expect(output).toContain('Set modelId to small:4b and measuredAt to');
    }
  });

  it('says what to do with no key and no model, and asks nothing', () => {
    const { status, output } = judge(answers(20), { hasKey: false });
    expect(status).toBe(1);
    expect(output).toContain('npm run judge-src--f:eval -- <model>');
    expect(output).not.toContain('asks');
  });

  it('stops at an empty model name, with a key too, before it costs money', () => {
    const { status, output } = judge(answers(20), { local: '', hasKey: true });
    expect(status).toBe(1);
    expect(output).toContain('The name of the model is empty');
    expect(output).not.toContain('asks');
  });

  it('gives a local model a second try, and never an answer that is too long', () => {
    const [first, ...others] = answers(20);
    const local = 'small:4b';
    const once = judge([{ ...first, question: 'badly once' }, ...others], {
      local,
    });
    expect(once.output).toContain('agrees with the person on 20 of 20');
    const long = { ...first, answer: 'good '.repeat(4000) };
    const tooLong = judge([long, ...others], { local });
    expect(tooLong.status).toBe(1);
    expect(tooLong.output).toContain('the limit is 3000');
    // Claude reads it whole.
    expect(judge([long, ...others]).status).toBe(0);
  });

  it('asks for all that the model saw, so that the judge knows its rules', () => {
    const marked: { question: string; answer: string }[] = jsonIn(
      filesOf()['evals/judge-src--f-answers.json']
    );
    for (const { question, answer } of marked) {
      expect(question).toBe('All that the model was asked, with its rules');
      expect(answer).toMatch(/^Its real answer as it came, /);
    }
  });

  it('is no proof with a date and no labels from a run', async () => {
    const row = ROWS.find((r) => r.requirement === 'CL-JUDGE')!;
    const solution = solutionFor({ place, requirement: 'CL-JUDGE' });
    const built = withDate(paste(row, solution));
    expect(await gapsIn(built)).toContain(`${F} CL-JUDGE`);
  });

  it('has the limit and the second try that a small model needs', async () => {
    const row = ROWS.find((r) => r.requirement === 'CL-JUDGE')!;
    const built = row.written!(
      paste(row, solutionFor({ place, requirement: 'CL-JUDGE' }))
    );
    const file = 'evals/judge-src--f.mts';
    const askedOf = async (code: string) =>
      (await gapsIn({ ...built, [file]: code })).filter((gap) =>
        gap.startsWith(file)
      );
    expect(await askedOf(built[file])).toEqual([]);
    // Without them the report asks for both.
    const bare = built[file]
      .replace(/isLocal \? fitToContext\((.*?), \w+\) : \1/, '$1')
      .replace(/withRetry\(ask\)/, 'ask()');
    expect((await askedOf(bare)).sort()).toEqual([
      `${file} LR7-context-budget`,
      `${file} LR7-retry`,
    ]);
  });

  it.each(['main.py', 'ask.go', 'Ask.java', 'ask.rb', 'ask.php', 'ask.ex'])(
    'gives the record of a judge for %s, whole but for what a run says',
    (file) => {
      const { files } = solutionFor({
        place: { ...place, file },
        requirement: 'CL-JUDGE',
      });
      const { code } = files.find((f) => f.path === RECORD)!;
      const record = withoutComments(code);
      expect(judgeCalibrationSchema.safeParse(JSON.parse(record)).success).toBe(
        false
      );
      const { records } = judgeCalibrationSchema.parse(
        JSON.parse(record.replace('<YYYY-MM-DD>', '2026-12-24'))
      );
      expect(records.map((r) => r.guards)).toEqual([[file]]);
    }
  );

  it('is the same program for a call in another language, and says why', async () => {
    const file = 'main.py';
    const python =
      'import ollama\n\ndef f(q):\n    return ollama.generate(model="qwen3:8b", prompt=q)\n';
    const repo = { [file]: python };
    expect(await stateOf(repo, file, 'CL-JUDGE')).toBe('gap');
    const noted = {
      '.ai/judge-calibration.json': '{"version":1,"records":[]}',
    };
    expect(await stateOf({ ...repo, ...noted }, file, 'CL-JUDGE')).toBe(
      'unknown .ai/judge-calibration.json'
    );
    const solution = solutionFor({
      place: { ...place, file },
      requirement: 'CL-JUDGE',
    });
    const [{ path: judgeFile, code }] = solution.files;
    expect(code.replace(/\n\/\/ /g, ' ')).toContain(
      'One in your own language works too, but the report cannot prove it, and takes it for one more call that needs a test, an eval and a judge.'
    );
    // What it says about the report is what the report does.
    const judge = `${python}\ndef main():\n    open("labels.jsonl", "w").write(f("good?"))\n`;
    const own = await gapsIn({ ...repo, 'judge.py': judge });
    for (const requirement of ['CL-GATE', 'CL-EVAL', 'CL-JUDGE'])
      expect(own).toContain(`judge.py ${requirement}`);
    const start = { ...repo, 'package.json': '{"scripts":{}}' };
    const built = withDate(paste({ repo: start, file }, solution));
    expect(await stateOf(built, file, 'CL-JUDGE')).not.toBe('present');
    const labels = judgeFile.replace('.mts', '-labels.jsonl');
    const done = { ...built, [labels]: LABELS };
    expect(await stateOf(done, file, 'CL-JUDGE')).toBe('present');
    // The judge asks for nothing of its own.
    expect((await gapsIn(done)).filter((gap) => !gap.startsWith(file))).toEqual(
      []
    );
  });
});

it.each(['src/f.ts', 'app/ask.py', 'ask.go', 'Ask.java', 'ask.rb', 'ask.rs'])(
  'says in %s that a text for a person needs no check of its shape',
  (file) => {
    const says = (cls: TouchpointClass) => {
      const place = { class: cls, file, line: 1 };
      const [{ code }] = solutionFor({ place, requirement: 'CL-TYPE' }).files;
      return code
        .replace(/\n(?:\/\/|#) /g, ' ')
        .includes(
          'Is the answer a text that only a person reads? Then there is nothing to check: leave this out. The report does not see that, so it goes on saying the same about this check.'
        );
    };
    expect(says('text-generation')).toBe(true);
    // What asks for a shape, and what a command prints for the code, is read.
    expect(says('structured-output')).toBe(false);
    expect(says('agent-cli')).toBe(false);
  }
);

it.each(['app/ask.py', 'ask.go', 'Ask.java', 'ask.rb', 'ask.rs', 'ask.ex'])(
  'says for which call in %s a second try and a second call are',
  (file) => {
    const says = (cls: TouchpointClass, requirement: string) => {
      const place = { class: cls, file, line: 1 };
      const [{ code }] = solutionFor({ place, requirement }).files;
      return code.replace(/\n(?:\/\/|#) /g, ' ');
    };
    const text = 'Is the answer a text that only a person reads?';
    expect(says('text-generation', 'CL-TYPE')).toContain(text);
    expect(says('text-generation', 'LR7-retry')).toContain(text);
    expect(says('structured-output', 'LR7-retry')).not.toContain(text);
    // The scan cannot tell whether a call there has both, so every one is told.
    expect(says('text-generation', 'LR7-schema-tools')).toMatch(
      /^(?:\/\/|#) Does this call give the model tools and also ask for the shape of the answer\?.* If it does only one of the two, there is nothing to do: the report does not see that/
    );
  }
);

it.each([
  ['CL-EVAL', 'text-generation', F],
  ['CL-JUDGE', 'text-generation', F],
  ['CL-EVAL', 'prompt', '.ai/skills/review.md'],
] as const)(
  'says how to run the program of %s (%s)',
  (requirement, cls, file) => {
    const place = { class: cls, file, line: 1 };
    const { files } = solutionFor({ place, requirement });
    const program = files.find((f) => f.path.endsWith('.mts'))!;
    const [, key] = /"([^"]+:eval)"/.exec(
      files.find((f) => f.path === 'package.json')!.code
    )!;
    expect(program.code).toContain(`\n// Run it with: npm run ${key}`);
  }
);

it('stops at each open line with a word that ends a program', () => {
  const open = ROWS.flatMap(({ cls, requirement, file }) =>
    solutionFor({ place: { class: cls, file, line: 1 }, requirement })
      .files.flatMap((f) => f.code.split('\n'))
      .filter((line) => line.includes('Not written yet'))
  );
  expect(open.length).toBeGreaterThan(10);
  expect(open.filter((line) => !isStop(line))).toEqual([]);
});

it('checks an answer the same way in every kind of model call', () => {
  const place = { class: 'structured-output', file: F, line: 1 } as const;
  const { files } = solutionFor({ place, requirement: 'CL-TYPE' });
  expect(files[0].code).toContain('Answer.parse(JSON.parse(text))');
});

it('names the real file and line', () => {
  const place = {
    class: 'mcp-tool-surface',
    file: 'src/f.ts',
    line: 7,
  } as const;
  const { files, need } = solutionFor({ place, requirement: 'CL-TYPE' });
  expect(need).toBe('harness');
  expect(files.map((f) => f.path)).toEqual(['src/f.ts:7']);
});

it.each([
  ...['\n', '\r', '\0', '\u2028', '\u2029', '\u202e', "'", '"', '`', '\\'],
  // GitHub would put a value in its place, also inside quotes.
  '$' + '{{',
])('gives no code for a path with %j in it, in any language', (sign) => {
  const name = `a${sign}LIVE`;
  const own = ROWS.map((row) => ({
    ...row,
    file:
      path.posix.basename(row.file) === 'SKILL.md'
        ? `.claude/skills/${name}/SKILL.md`
        : row.file.replace(/\w+(?=\.\w+$)/, () => name),
  }));
  const inGo = own
    .filter((row) => row.cls !== 'prompt')
    .map((row) => ({ ...row, file: `${name}.go` }));
  for (const { cls, requirement, file } of [...own, ...inGo]) {
    const place = { class: cls, file, line: 3 };
    const { files } = solutionFor({ place, requirement });
    expect(files.map((f) => f.path)).toEqual([`${file.replace(sign, '?')}:3`]);
    expect(files[0].code).toContain('There is no code here');
    expect(files[0].code).not.toContain('LIVE');
  }
});

it.each([' ', '$(', '${', '#{', '?>', ';', '&', '|', '*', ':'])(
  'gives another language no test and no eval for a path with %j in it',
  (sign) => {
    const codeFor = (file: string, requirement: string) => {
      const place = { class: 'text-generation', file, line: 3 } as const;
      return solutionFor({ place, requirement }).files[0].code;
    };
    for (const file of [`a${sign}b.go`, `a${sign}b/main.py`, '-a.rb']) {
      for (const requirement of ['CL-GATE', 'CL-EVAL'])
        expect(codeFor(file, requirement)).toContain('There is no code here');
      // This one goes to the line of the call and names no file.
      expect(codeFor(file, 'CL-TYPE')).not.toContain('no code here');
    }
    // Such names are common for the routes of a web project. An import cannot
    // name one with these two.
    const route = codeFor(`app/(shop)/[...id]/$a${sign}b.ts`, 'CL-GATE');
    expect(route).toContain(
      /[#?]/.test(sign) ? 'There is no code here' : `from './$a${sign}b';`
    );
  }
);

it.each(['src/a#b.ts', 'src/a?b.js', 'a%b.ts', 'src/c#/f.js', '50%/f.ts'])(
  'gives no test and no eval that would import a name such as that of %s',
  (file) => {
    const filesFor = (requirement: string, cls: TouchpointClass) =>
      solutionFor({ place: { class: cls, file, line: 3 }, requirement }).files;
    for (const requirement of ['CL-GATE', 'CL-EVAL']) {
      const [{ path: to, code }] = filesFor(requirement, 'text-generation');
      // The test stands beside the file, so it does not name the folder.
      const isNamed = requirement === 'CL-EVAL' || !file.includes('/f.');
      expect(to === `${file}:3`).toBe(isNamed);
      expect(code.includes('name "#", "?" or "%"')).toBe(isNamed);
    }
    // This one goes into the file itself, and an eval only reads a prompt.
    const [{ code }] = filesFor('CL-TYPE', 'text-generation');
    expect(code).not.toContain('There is no code here');
    expect(filesFor('CL-EVAL', 'prompt')[0].path).toMatch(/^evals\/.*\.json$/);
  }
);

it.each(['src/\u6a21\u578b.go', 'e\u0301quipe/main.py', '\u0661/a.rb'])(
  'knows letters and digits of any language in the path of %s',
  (file) => {
    const place = { class: 'text-generation', file, line: 3 } as const;
    // A Go eval imports the package by the name of its module.
    const sources = [
      { file: 'go.mod', text: 'module example.com/shop\n' },
      { file, text: 'package src\n' },
    ];
    for (const requirement of ['CL-GATE', 'CL-EVAL']) {
      const { files } = solutionFor({ place, requirement, sources });
      expect(files[0].path).not.toBe(`${file}:3`);
      expect(JSON.stringify(files)).not.toContain('There is no code here');
    }
  }
);

it('gives no TypeScript code for another language', () => {
  const place = {
    class: 'mcp-tool-surface',
    file: 'main.go',
    line: 3,
  } as const;
  const { files } = solutionFor({ place, requirement: 'CL-TYPE' });
  expect(files.map((f) => f.path)).toEqual(['main.go:3']);
  expect(files[0].code).not.toContain('zod');
});

it('throws for a pair without a recipe', () => {
  const place = { class: 'prompt', file: '.ai/skills/a.md', line: 1 } as const;
  expect(() => solutionFor({ place, requirement: 'CL-JUDGE' })).toThrow(
    'no solution for prompt CL-JUDGE'
  );
});
