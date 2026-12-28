import ts from 'typescript';

import type { TouchpointClass } from '../inventory-schema';
import { CODE_FILE } from '../package-scripts';
import { type Solution, solutionFor } from '../solutions';
import { type Files, graphOf } from './fixtures/graph-of';

interface Row {
  cls: TouchpointClass;
  requirement: string;
  file: string;
  repo: Files;
  /** The place's file with the recipe's code put in at its line. */
  body: (code: string) => string;
}

const F = 'src/f.ts';
const PKG = '{"scripts":{"test":"jest"}}';
/** Code that calls a local model. */
const call = (body: string) =>
  `import { embed, generateText, Output } from 'ai';\nimport { z } from 'zod';\nimport { createOpenAI } from '@ai-sdk/openai';\nconst model = createOpenAI({ baseURL: 'http://localhost:11434/v1' })('qwen3:8b');\nexport async function f(system: string, prompt: string) {\n${body}\n}\n`;
const agent = (body: string) =>
  `import { spawnSync } from 'node:child_process';\nimport { z } from 'zod';\nexport function f(q: string) {\nconst argv = ['codex', 'exec', q];\nconst run = spawnSync(argv[0], argv.slice(1));\n${body}\n}\n`;
const mcp = (body: string) =>
  `import { z } from 'zod';\nimport { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';\nimport { Server } from '@modelcontextprotocol/sdk/server/index.js';\nconst server = new Server({ name: 'x', version: '1' }, {});\nconst go = (p: string) => p;\nserver.setRequestHandler(CallToolRequestSchema, async (request) => {\n${body}\n});\n`;

const TEXT = 'const { text } = await generateText({ model, system, prompt });';
const TOOLS =
  'const result = await generateText({ model, tools: {}, system, prompt });';
const VECTOR = 'const { embedding } = await embed({ model, value: prompt });';

const ROWS: Row[] = [
  {
    cls: 'text-generation',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: call(`${TEXT}\nreturn JSON.parse(text);`),
      'package.json': PKG,
    },
    body: (code) => call(`${TEXT}\n${code}\nreturn answer;`),
  },
  {
    cls: 'tool-use',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: call(`${TOOLS}\nreturn result.toolCalls[0].input;`),
      'package.json': PKG,
    },
    body: (code) => call(`${TOOLS}\n${code}\nreturn args;`),
  },
  {
    cls: 'embedding',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: call(`${VECTOR}\nreturn embedding;`),
      'package.json': PKG,
    },
    body: (code) => call(`${VECTOR}\n${code}\nreturn vector;`),
  },
  {
    cls: 'agent-cli',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: agent('return JSON.parse(run.stdout.toString());'),
      'package.json': PKG,
    },
    body: (code) => agent(`${code}\nreturn answer;`),
  },
  {
    cls: 'mcp-tool-surface',
    requirement: 'CL-TYPE',
    file: F,
    repo: {
      [F]: mcp('return go(request.params.arguments.path);'),
      'package.json': PKG,
    },
    body: (code) => mcp(`${code}\nreturn go(args.data.path);`),
  },
];

/** The repository after a developer has put the recipe in. */
const paste = ({ repo, file, body }: Row, solution: Solution): Files => ({
  ...repo,
  ...Object.fromEntries(
    solution.files.map(({ path, code }) =>
      path.startsWith(`${file}:`) ? [file, body(code)] : [path, code]
    )
  ),
});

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

it.each(ROWS)(
  'the recipe for $cls $requirement in $file closes its gap',
  async (row) => {
    const { cls, requirement, file, repo } = row;
    expect(await gapsIn(repo)).toContain(`${file} ${requirement}`);
    const place = (await graphOf(repo)).touchpoints.find(
      (t) => t.file === file
    )!;
    expect(place.class).toBe(cls);
    const built = paste(row, solutionFor({ place, requirement }));
    expect(syntaxErrors(built)).toEqual([]);
    expect(await gapsIn(built)).not.toContain(`${file} ${requirement}`);
  }
);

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

it('gives no TypeScript code for another language', () => {
  const place = {
    class: 'mcp-tool-surface',
    file: 'main.go',
    line: 3,
  } as const;
  expect(solutionFor({ place, requirement: 'CL-TYPE' }).files).toEqual([
    { path: 'main.go:3', code: 'There is no code for this language yet.' },
  ]);
});

it('throws for a pair without a recipe', () => {
  const place = { class: 'prompt', file: '.ai/skills/a.md', line: 1 } as const;
  expect(() => solutionFor({ place, requirement: 'CL-JUDGE' })).toThrow(
    'no solution for prompt CL-JUDGE'
  );
});
