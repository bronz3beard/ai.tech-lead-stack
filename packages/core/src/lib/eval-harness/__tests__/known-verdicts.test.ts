import { type Files, type Verdict, verdictOf } from './fixtures/graph-of';
import { SCHEMAS } from './fixtures/inputs';

const BUDGET = 'LR7-context-budget';
const prompt = (name: string) =>
  `---\nname: ${name}\nmodes: [mcp]\ntargets: [local]\n---\nDo it.\n`;
const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });
const CI = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n';
const WF = '.github/workflows/ci.yml';
const LOCAL =
  "import { createOpenAI } from '@ai-sdk/openai';\nexport const local = createOpenAI({ baseURL: 'http://localhost:11434/v1' });\n";
const call = (body: string) =>
  `import { generateText } from 'ai';\nimport { writeFile } from 'node:fs/promises';\nexport async function go(model, q) {\n${body}\n}\n${SCHEMAS}`;
/** A call that asks for `output` and reads its answer. */
const shaped = (output: string, body = '  return output.id;') =>
  call(
    `  const { output } = await generateText({ model, prompt: q, output: ${output} });\n${body}`
  );
const JUDGE = call(
  "  const { text } = await generateText({ model, prompt: q });\n  await writeFile('labels.jsonl', text);"
);
const SKILLS = {
  '.ai/skills/a.md': prompt('a'),
  '.ai/skills/b.md': prompt('b'),
};
const SHELL = {
  ...SKILLS,
  'package.json': pkg({ validate: 'bash scripts/v.sh' }),
  'tools/v.ts': "read('.ai/skills');\n",
};
/** A pull request runs this `lint` script; `sync.sh` names the prompts. */
const linted = (lint: string, more: Files = {}) => ({
  ...SKILLS,
  'scripts/sync.sh': 'cp -r .ai/skills out/\n',
  [WF]: CI.replace('npm test', 'npm run lint'),
  'package.json': pkg({ lint }),
  ...more,
});
const SKILL = '.claude/skills/a/SKILL.md';
const CLAUDE = {
  [SKILL]: prompt('a'),
  'package.json': pkg({
    eval: 'node e.mjs',
    validate: 'node v.mjs',
    test: 'jest',
  }),
  'e.mjs': "read('.claude/skills');\n",
  'v.mjs': "read('.claude/skills');\n",
  'a.test.mjs': "read('.claude/skills');\n",
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n      - run: npm run validate\n',
};
const mcp = (handler: string, head = '') =>
  `import { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';\n${head}server.setRequestHandler(CallToolRequestSchema, ${handler});\n${SCHEMAS}`;
const agent = (body: string) =>
  `import { spawnSync } from 'node:child_process';\nexport function go(q) {\n  const argv = ['codex', 'exec', q];\n${body}\n}\n${SCHEMAS}`;
const RUN = '  const r = spawnSync(argv[0], argv.slice(1));\n';
/** The same with one command by its name. */
const named = (body: string) => agent(body).replace(/^ .*argv.*\n/m, '');
/** A function that acts and uses the text of a model. */
const text = (body: string) =>
  call(
    `  await writeFile('x', q);\n  const { text, usage } = await generateText({ model, prompt: q });\n${body}`
  );
const TEST = "it('x', () => {});\n";
const SERVER = {
  'src/server/index.ts': mcp('async (r) => r'),
  'package.json': pkg({ test: 'node --test' }),
};
/** Two packages; a test of the first one imports its server. A pull request
 * runs `step`, and each package has the `test` script given for it. */
const packages = (
  step: string,
  test: { root?: string; app?: string; lib?: string },
  more: Files = {}
) => {
  const has = (own?: string) => pkg(own === undefined ? {} : { test: own });
  return {
    'package.json': has(test.root),
    'packages/app/package.json': JSON.stringify({
      name: '@me/app',
      ...JSON.parse(has(test.app)),
    }),
    'packages/lib/package.json': has(test.lib),
    'packages/app/s.ts': mcp('async (r) => r'),
    'packages/app/s.test.ts': `import './s';\n${TEST}`,
    [WF]: CI.replace('npm test', step),
    ...more,
  };
};
const IN_APP = '\n        working-directory: packages/app';
const ADDRESS = "export const url = 'http://localhost:11434/api/generate';\n";
const ACTS = (head: string) =>
  `${head}\nimport { writeFile } from 'node:fs/promises';\nexport const log = (r) => writeFile('a', r);\n`;
const starts = (file: string) =>
  `import { spawn } from 'node:child_process';\nspawn('node', ['dist/${file}']);\n`;

/** Defect, name, files, touchpoint file, requirement, verdict. */
type Case = [string, string, Files, string, string, Verdict];
// prettier-ignore
const CASES: Case[] = [
  ['D2', 'a prompt has no call to bound', SKILLS, '.ai/skills/a.md', BUDGET, 'not-applicable'],
  ['D2', 'a local call with an unbounded prompt', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: q });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a limit passed on by a spread', { 'a.ts': LOCAL, 'b.ts': call('  const o = truncate({ prompt: q });\n  return generateText({ model, ...o });') }, 'b.ts', BUDGET, 'met'],
  ['D15', 'a limit that a later property replaces', { 'a.ts': LOCAL, 'b.ts': call('  const o = truncate({ prompt: q });\n  return generateText({ model, ...o, prompt: q });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a limit written in the call', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: truncateToTokens(q, 9) });') }, 'b.ts', BUDGET, 'met'],
  ['D15', 'a limit spread in the call', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, ...truncate({ prompt: q }) });') }, 'b.ts', BUDGET, 'met'],
  ['D15', 'a limit in the call that a later property replaces', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, ...truncate({ prompt: q }), prompt: q });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a limit on the system text only', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, system: truncate(S, 100), prompt: q });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a system text held in a limited const', { 'a.ts': LOCAL, 'b.ts': call('  const s = truncate(S, 100);\n  return generateText({ model, system: s, prompt: q });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a limited title beside a raw body', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: `Title: ${truncate(q, 50)}\\n\\n${body}` });') }, 'b.ts', BUDGET, 'unknown'],
  ['D15', 'a limited title in a const beside a raw body', { 'a.ts': LOCAL, 'b.ts': call('  const t = truncate(q, 50);\n  return generateText({ model, prompt: t + body });') }, 'b.ts', BUDGET, 'unknown'],
  ['D15', 'a limit in one branch of a condition', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: S ? truncate(body) : body });') }, 'b.ts', BUDGET, 'unknown'],
  ['D15', 'a count of tokens written into the text', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: `${body}\\n(${countTokens(body)} tokens)` });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a count in a const written into the text', { 'a.ts': LOCAL, 'b.ts': call('  const n = countTokens(body);\n  return generateText({ model, prompt: `${body} (${n} tokens)` });') }, 'b.ts', BUDGET, 'gap'],
  ['D15', 'a count of tokens that guards', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: countTokens(q) > 99 ? q.slice(0, 99) : q });') }, 'b.ts', BUDGET, 'met'],
  ['D15', 'a limited message before a raw history', { 'a.ts': LOCAL, 'b.ts': call("  return generateText({ model, messages: [{ role: 'user', content: truncate(q) }, ...body] });") }, 'b.ts', BUDGET, 'unknown'],
  ['D15', 'a limited message after a written system text', { 'a.ts': LOCAL, 'b.ts': call("  return generateText({ model, messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: truncate(q) }] });") }, 'b.ts', BUDGET, 'met'],
  ['D15', 'a limited message after a system text from a parameter', { 'a.ts': LOCAL, 'b.ts': call("  return generateText({ model, messages: [{ role: 'system', content: S }, { role: 'user', content: truncate(q) }] });") }, 'b.ts', BUDGET, 'unknown'],
  ['D15', 'a limited text in a written sentence', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: `Summarise: ${truncate(q)}` });') }, 'b.ts', BUDGET, 'met'],
  ['D15', 'a limit set outside the callback', { 'a.ts': LOCAL, 'b.ts': call('  const o = truncate({ prompt: q });\n  return withRetry(async () => generateText({ model, ...o }));') }, 'b.ts', BUDGET, 'met'],
  ['D2', 'a local call with a bounded prompt', { 'a.ts': LOCAL, 'b.ts': call('  const p = truncateToTokens(q, 9);\n  return generateText({ model, prompt: p });') }, 'b.ts', BUDGET, 'met'],
  ['D2', 'an embedding made with fetch, whose body no rule reads', { 'a.ts': "export const embed = (q) => fetch('http://localhost:11434/api/embeddings', { method: 'POST', body: JSON.stringify({ model: 'm', prompt: q.slice(0, 99) }) });\n" }, 'a.ts', BUDGET, 'unknown'],
  ['D2', 'a local agent command, whose options no rule reads', { 'a.ts': "export const argv = ['ollama', 'run', 'm', 'q'];\n" }, 'a.ts', BUDGET, 'not-applicable'],
  ['D3', 'an eval names the prompt', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('.ai/skills', 'a.md');\n" }, '.ai/skills/a.md', 'CL-EVAL', 'met'],
  ['D3', 'an eval names another prompt of the folder', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('.ai/skills', 'a.md');\n" }, '.ai/skills/b.md', 'CL-EVAL', 'unknown'],
  ['D3', 'an eval names another prompt by its path', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('.ai/skills/a.md');\n" }, '.ai/skills/b.md', 'CL-EVAL', 'gap'],
  ['D3', 'an eval names the prompt by an imported constant', { ...SKILLS, 'package.json': pkg({ eval: 'tsx e.ts' }), 'n.ts': "export const NAME = 'a';\n", 'e.ts': "import { NAME } from './n';\nread('.ai/skills', `${NAME}.md`);\n" }, '.ai/skills/a.md', 'CL-EVAL', 'met'],
  ['D3', 'an eval names the same path in a package', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('packages/x/.ai/skills/a.md');\n" }, '.ai/skills/a.md', 'CL-EVAL', 'gap'],
  ['D3', 'an eval names a folder with a longer name', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('.ai/skills-archive/a.md');\n" }, '.ai/skills/a.md', 'CL-EVAL', 'gap'],
  ['D3', 'an eval imports a helper with the name of a prompt', { ...SKILLS, 'package.json': pkg({ eval: 'tsx e.ts' }), 'e.ts': "import { a } from './a';\na(read(join('.ai/skills', 'b.md')));\n" }, '.ai/skills/a.md', 'CL-EVAL', 'gap'],
  ['D3', 'an eval names the folder of all skill folders', CLAUDE, SKILL, 'CL-EVAL', 'unknown'],
  ['D12', 'a check program names the folder of all skill folders', CLAUDE, SKILL, 'CL-TYPE', 'unknown'],
  ['D12', 'a CI check and a CI test name the folder of all skill folders', CLAUDE, SKILL, 'CL-GATE', 'unknown'],
  ['D12', 'a CI check reads one other prompt', { ...SKILLS, 'package.json': pkg({ validate: 'v .ai/skills/b.md' }), [WF]: CI.replace('npm test', 'npm run validate') }, '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D3', 'an eval builds the path of a prompt from its name', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': 'read(`.ai/skills/${name}.md`);\n' }, '.ai/skills/a.md', 'CL-EVAL', 'unknown'],
  ['D3', 'an eval names the prompt below a root in a variable', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': 'read(`${root}/.ai/skills/a.md`);\n' }, '.ai/skills/a.md', 'CL-EVAL', 'met'],
  ['D3', 'no eval at all', { ...SKILLS, 'package.json': pkg({}) }, '.ai/skills/a.md', 'CL-EVAL', 'gap'],
  ['D12', 'a CI check runs a program that names the folder', { ...SKILLS, 'package.json': pkg({ 'validate:all': 'bash v.sh' }), [WF]: CI.replace('npm test', 'npm run validate:all'), 'v.sh': './node_modules/.bin/tsx tools/v.ts --check\n', 'tools/v.ts': "read('.ai/skills');\n" }, '.ai/skills/a.md', 'CL-GATE', 'unknown'],
  ['D12', 'a pull request runs a program that names the folder', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI.replace('npm test', 'node tools/v.ts'), 'tools/v.ts': "read('.ai/skills');\n" }, '.ai/skills/a.md', 'CL-GATE', 'unknown'],
  ['D12', 'a pull request runs such a program through a shell file', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI.replace('npm test', 'bash v.sh'), 'v.sh': 'npx tsx tools/v.ts\n', 'tools/v.ts': "read('.ai/skills');\n" }, '.ai/skills/a.md', 'CL-TYPE', 'unknown'],
  ['D12', 'a pull request runs such a program through a package script', { ...SKILLS, 'package.json': pkg({ 'prompts:verify': 'node tools/v.ts' }), [WF]: CI.replace('npm test', 'npm run prompts:verify'), 'tools/v.ts': "read('.ai/skills');\n" }, '.ai/skills/a.md', 'CL-GATE', 'unknown'],
  ['D12', 'only a push runs such a program', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI.replace('npm test', 'node tools/v.ts').replace('pull_request', 'push'), 'tools/v.ts': "read('.ai/skills');\n" }, '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a check program found from the folder of its shell file', { ...SHELL, 'scripts/v.sh': 'npx tsx "$(dirname "$0")/../tools/v.ts"\n' }, '.ai/skills/a.md', 'CL-TYPE', 'unknown'],
  ['D12', 'a check program in the folder a shell file goes to', { ...SHELL, 'scripts/v.sh': 'cd tools\nnpx tsx v.ts\n' }, '.ai/skills/a.md', 'CL-TYPE', 'unknown'],
  ['D12', 'a check program in the folder a script goes to', { ...SHELL, 'package.json': pkg({ validate: 'cd tools && npx tsx v.ts' }) }, '.ai/skills/a.md', 'CL-TYPE', 'unknown'],
  ['D12', 'a shell file calls another', { ...SHELL, 'scripts/v.sh': 'bash scripts/in.sh\n', 'scripts/in.sh': 'npx tsx tools/v.ts\n' }, '.ai/skills/a.md', 'CL-TYPE', 'unknown'],
  ['D12', 'a shell file runs one in its own folder', { ...SHELL, 'scripts/v.sh': '"$(dirname "$0")/in.sh"\n', 'scripts/in.sh': 'bash scripts/v.sh\nnpx tsx tools/v.ts\n' }, '.ai/skills/a.md', 'CL-TYPE', 'unknown'],
  ['D12', 'a shell file only prints the name of another', { ...SHELL, 'scripts/v.sh': 'echo scripts/in.sh\n# bash scripts/in.sh\n', 'scripts/in.sh': 'npx tsx tools/v.ts\n' }, '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a lint script runs a shell file that names the folder (CL-TYPE)', linted('bash scripts/sync.sh'), '.ai/skills/a.md', 'CL-TYPE', 'met'],
  ['D12', 'a lint script runs a shell file that names the folder (CL-GATE)', linted('bash scripts/sync.sh'), '.ai/skills/a.md', 'CL-GATE', 'met'],
  ['D12', 'a lint script only reads such a shell file (CL-TYPE)', linted('shellcheck -x . scripts/sync.sh'), '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a lint script only reads such a shell file (CL-GATE)', linted('shellcheck -x . scripts/sync.sh'), '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a lint script looks for changes in such a shell file (CL-TYPE)', linted('git diff --exit-code . scripts/sync.sh'), '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a lint script looks for changes in such a shell file (CL-GATE)', linted('git diff --exit-code . scripts/sync.sh'), '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a shell file reads such a shell file on its next line (CL-TYPE)', linted('bash scripts/lint.sh', { 'scripts/lint.sh': 'shellcheck \\\n  scripts/sync.sh\n' }), '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a shell file reads such a shell file on its next line (CL-GATE)', linted('bash scripts/lint.sh', { 'scripts/lint.sh': 'shellcheck \\\n  scripts/sync.sh\n' }), '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a lint script reads such a shell file as bash (CL-TYPE)', linted('shellcheck -s bash scripts/sync.sh'), '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a lint script reads such a shell file as bash (CL-GATE)', linted('shellcheck -s bash scripts/sync.sh'), '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a lint script checks only the syntax of such a shell file (CL-TYPE)', linted('bash -n scripts/sync.sh'), '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a lint script checks only the syntax of such a shell file (CL-GATE)', linted('bash -n scripts/sync.sh'), '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a lint script leaves the folder out (CL-TYPE)', linted('markdownlint . --ignore .ai/skills'), '.ai/skills/a.md', 'CL-TYPE', 'gap'],
  ['D12', 'a lint script leaves the folder out (CL-GATE)', linted('markdownlint . --ignore .ai/skills'), '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a lint script leaves another folder out (CL-TYPE)', linted('markdownlint --ignore dist .ai/skills'), '.ai/skills/a.md', 'CL-TYPE', 'met'],
  ['D12', 'a lint script leaves another folder out (CL-GATE)', linted('markdownlint --ignore dist .ai/skills'), '.ai/skills/a.md', 'CL-GATE', 'met'],
  ['D12', 'a test names the prompt folder', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI, 'a.test.ts': "check(join(root, '.ai', 'skills'));\n" }, '.ai/skills/a.md', 'CL-GATE', 'unknown'],
  ['D12', 'nothing names the prompt folder', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI, 'a.test.ts': 'check(1);\n' }, '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a validate script names the folder', { ...SKILLS, 'package.json': pkg({ validate: 'v .ai/skills/*.md' }) }, '.ai/skills/a.md', 'CL-TYPE', 'met'],
  ['D4', 'a CI test starts the built server', { ...SERVER, [WF]: CI, 's.test.mjs': starts('server.mjs') }, 'src/server/index.ts', 'CL-GATE', 'unknown'],
  ['D4', 'that test runs on no pull request', { ...SERVER, 's.test.mjs': starts('server.mjs') }, 'src/server/index.ts', 'CL-GATE', 'gap'],
  ['D4', 'a CI test starts another program', { ...SERVER, [WF]: CI, 's.test.mjs': starts('other.mjs') }, 'src/server/index.ts', 'CL-GATE', 'gap'],
  ['D4', 'a CI test imports the server', { ...SERVER, [WF]: CI, 's.test.mjs': `import './src/server/index.ts';\n${TEST}` }, 'src/server/index.ts', 'CL-GATE', 'met'],
  ['D4', 'a CI that is not read', { ...SERVER, '.gitlab-ci.yml': 'a: 1\n' }, 'src/server/index.ts', 'CL-GATE', 'unknown'],
  ['D4', 'a CI test imports it by a path alias', { ...SERVER, [WF]: CI, 's.test.ts': "import '@/server/index';\n" }, 'src/server/index.ts', 'CL-GATE', 'unknown'],
  ['D4', 'a CI test requires it', { ...SERVER, [WF]: CI, 's.test.js': `require('./src/server/index.ts');\n${TEST}` }, 'src/server/index.ts', 'CL-GATE', 'met'],
  ['D4', 'a CI test requires a file that requires it', { ...SERVER, [WF]: CI, 'app.cjs': "require('./src/server');\n", 's.test.cjs': `require('./app');\n${TEST}` }, 'src/server/index.ts', 'CL-GATE', 'met'],
  ['D4', 'a CI test requires it by a path alias', { ...SERVER, [WF]: CI, 's.test.js': "require('~/server/index');\n" }, 'src/server/index.ts', 'CL-GATE', 'unknown'],
  ['D4', 'a pull request runs the test of a root that has none', packages('npm test', { app: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'gap'],
  ['D4', 'a pull request runs the test of each package', packages('pnpm -r test', { app: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'the root test runs that of each package', packages('npm test', { root: 'pnpm -r test', app: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'the root test runs that of each package, this one has none', packages('npm test', { root: 'pnpm -r test', lib: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'gap'],
  ['D4', 'a pull request runs the test of each package that has one', packages('pnpm -r test', { lib: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'gap'],
  ['D4', 'a pull request runs the test of all workspaces', packages('npm test --workspaces', { app: 'mocha *.test.ts' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'a pull request runs the test of one workspace', packages('npm test -w @me/app', { app: 'mocha *.test.ts' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'a pull request selects the package', packages('pnpm --filter "@me/app" test', { app: 'mocha *.test.ts' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'a pull request selects packages by a pattern', packages("pnpm --filter './packages/*' run test", { app: 'mocha *.test.ts' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'a pull request selects another package', packages('pnpm --filter ./packages/lib test', { app: 'jest', lib: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'gap'],
  ['D4', 'a pull request goes to the package', packages('cd packages/app && npm test', { app: 'mocha *.test.ts' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'a pull request goes to another package', packages('cd packages/lib && npm test', { app: 'jest', lib: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'gap'],
  ['D4', 'a step runs in the package', packages(`npm test${IN_APP}`, { app: 'mocha *.test.ts' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'a step runs in a package without a test', packages(`npm test${IN_APP}`, { root: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'gap'],
  ['D4', 'a step runs in a folder of the matrix', packages(`npm test${IN_APP.replace('packages/app', '${{ matrix.dir }}')}`, { app: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'unknown'],
  ['D4', 'a step selects a package of the matrix', packages('pnpm --filter ${{ matrix.name }} test', { app: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'unknown'],
  ['D4', 'the root test covers all packages', packages('npm test', { root: 'jest' }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D4', 'the root test is one more step away', packages('npm run ci', {}, { 'package.json': pkg({ ci: 'npm run lint && npm test', test: 'jest' }) }), 'packages/app/s.ts', 'CL-GATE', 'met'],
  ['D12', 'a step runs a check in a package that does not have it', { ...SKILLS, 'package.json': pkg({ lint: 'v .ai/skills' }), 'web/package.json': pkg({}), [WF]: `${CI.replace('npm test', 'npm run lint')}        working-directory: web\n` }, '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a step runs a check in the package that has it', { ...SKILLS, 'package.json': pkg({}), 'web/package.json': pkg({ lint: 'v ../.ai/skills' }), [WF]: `${CI.replace('npm test', 'npm run lint')}        working-directory: web\n` }, '.ai/skills/a.md', 'CL-GATE', 'met'],
  ['D5', 'the callback checks the arguments', { 's.ts': mcp('async (r) => run(S.parse(r.params.arguments))') }, 's.ts', 'CL-TYPE', 'met'],
  ['D5', 'a handler in another file checks them', { 's.ts': mcp('async (r) => save(r.params.arguments)', "import { save } from './h';\n"), 'h.ts': `export function save(args) {\n  return S.safeParse(args);\n}\n${SCHEMAS}` }, 's.ts', 'CL-TYPE', 'met'],
  ['D5', 'one of two handlers only casts them', { 's.ts': mcp('async (r) => r.x ? save(r.params.arguments) : load(r.params.arguments)', "import { save, load } from './h';\n"), 'h.ts': 'export function save(args) {\n  return S.safeParse(args);\n}\nexport function load(args) {\n  return args.id as string;\n}\n' }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the arguments are logged, then checked in each case', { 's.ts': mcp("async (r) => {\n  const args = r.params.arguments;\n  console.error('call', args);\n  switch (r.params.name) {\n    case 'a': {\n      return go(await S.parseAsync(args));\n    }\n  }\n}") }, 's.ts', 'CL-TYPE', 'met'],
  ['D5', 'the arguments are used before they are checked', { 's.ts': mcp('async (r) => {\n  unlinkSync(r.params.arguments.path);\n  return S.parse(r.params.arguments);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the answer of the check is not used', { 's.ts': mcp('async (r) => {\n  S.safeParse(r.params.arguments);\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'a rejected check is caught and forgotten', { 's.ts': mcp('async (r) => {\n  S.parseAsync(r.params.arguments).catch(() => {});\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'a check in a const whose failure is dropped', { 's.ts': mcp('async (r) => {\n  const p = S.parseAsync(r.params.arguments);\n  p.catch(() => {});\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the answer of the check is made void', { 's.ts': mcp('async (r) => {\n  void S.safeParse(r.params.arguments);\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the answer of the check goes to the log', { 's.ts': mcp('async (r) => {\n  console.log(S.safeParse(r.params.arguments));\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'a failed check is only logged', { 's.ts': mcp('async (r) => {\n  const v = S.safeParse(r.params.arguments);\n  if (!v.success) console.warn(v.error);\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'unknown'],
  ['D5', 'another object has a property with the name of the answer', { 's.ts': mcp('async (r) => {\n  const data = S.safeParse(r.params.arguments);\n  unlinkSync(r.params.arguments.path);\n  return res.data;\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the good path is left before a raw use', { 's.ts': mcp('async (r) => {\n  if (S.safeParse(r.params.arguments).success) return ok();\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'unknown'],
  ['D5', 'a check after an or, with a way out', { 's.ts': mcp('async (r) => {\n  const args = r.params.arguments;\n  if (!args || !S.safeParse(args).success) return fail();\n  return unlinkSync(args.path);\n}') }, 's.ts', 'CL-TYPE', 'met'],
  ['D5', 'a failed check returns, and its data is used', { 's.ts': mcp('async (r) => {\n  const v = await S.safeParseAsync(r.params.arguments);\n  if (!v.success) return fail(v.error);\n  return unlinkSync(v.data.path);\n}') }, 's.ts', 'CL-TYPE', 'met'],
  ['D5', 'a check in a try whose catch returns', { 's.ts': mcp('async (r) => {\n  try {\n    S.parse(r.params.arguments);\n  } catch (e) {\n    return fail(e);\n  }\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'met'],
  ['D5', 'a check in a try whose catch goes on', { 's.ts': mcp('async (r) => {\n  try {\n    S.parse(r.params.arguments);\n  } catch {}\n  return unlinkSync(r.params.arguments.path);\n}') }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the arguments are read by a name in brackets', { 's.ts': mcp("async (r) => {\n  if (r.params.name === 'a') return S.parse(r.params.arguments);\n  return unlinkSync(r.params['arguments'].path);\n}") }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'a class in the log gets the arguments', { 's.ts': mcp('async (r) => {\n  console.log(new Deleter(r.params.arguments));\n  return S.parse(r.params.arguments);\n}') }, 's.ts', 'CL-TYPE', 'unknown'],
  ['D5', 'a map may get a handler that checks nothing', { 's.ts': mcp('async (r) => tools[r.params.name](r.params.arguments)', 'const ok = (a) => S.parse(a);\nconst rm = (a) => unlinkSync(a.path);\nconst tools = { ok };\ntools.extra ||= rm;\n') }, 's.ts', 'CL-TYPE', 'unknown'],
  ['D5', 'one handler of a map checks nothing', { 's.ts': mcp('async (r) => {\n  const handler = tools[r.params.name];\n  return handler(r.params.arguments);\n}', "import { rm } from './rm';\nimport { handler as search } from './h';\nconst tools = { rm, search };\n"), 'rm.ts': 'export const rm = (args) => unlinkSync(args.path);\n', 'h.ts': 'export function handler(args) {\n  return S.parse(args);\n}\n' }, 's.ts', 'CL-TYPE', 'gap'],
  ['D5', 'the handler is chosen while the server runs', { 's.ts': mcp('async (r) => {\n  const handler = tools.get(r.params.name);\n  return handler(r.params.arguments);\n}', "import { handler } from './h';\n"), 'h.ts': 'export function handler(args) {\n  return S.parse(args);\n}\n' }, 's.ts', 'CL-TYPE', 'unknown'],
  ['D5', 'the handler comes from a package', { 's.ts': mcp('dispatch', "import { dispatch } from 'tools';\n") }, 's.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'generated text is only returned', { 'b.ts': call("  const { text } = await generateText({ model, prompt: q });\n  await writeFile('x', q);\n  return text;") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'generated text is parsed as JSON, unchecked', { 'b.ts': call("  const { text } = await generateText({ model, prompt: q });\n  await writeFile('x', q);\n  return JSON.parse(text);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'generated text is parsed and checked', { 'b.ts': call("  const { text } = await generateText({ model, prompt: q });\n  await writeFile('x', q);\n  return S.parse(JSON.parse(text));") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'an agent command that is only returned', { 'a.ts': agent('  return argv;') }, 'a.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'an agent runs here, output only returned', { 'a.ts': agent(`${RUN}  return r.stdout;`) }, 'a.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'an agent runs here, output read as JSON, unchecked', { 'a.ts': agent(`${RUN}  return JSON.parse(r.stdout);`) }, 'a.ts', 'CL-TYPE', 'gap'],
  ['D8', 'an agent runs here, its bytes made text and checked', { 'a.ts': agent(`${RUN}  return S.parse(JSON.parse(String(r.stdout)));`) }, 'a.ts', 'CL-TYPE', 'met'],
  ['D8', 'an agent runs by its name, output read as JSON, unchecked', { 'a.ts': named("  return JSON.parse(execFileSync('claude', ['-p', q]));") }, 'a.ts', 'CL-TYPE', 'gap'],
  ['D8', 'an agent runs by its name, output checked', { 'a.ts': named("  return S.parse(JSON.parse(execFileSync('claude', ['-p', q])));") }, 'a.ts', 'CL-TYPE', 'met'],
  ['D8', 'an agent runs here, output checked', { 'a.ts': agent(`${RUN}  return S.parse(JSON.parse(r.stdout));`) }, 'a.ts', 'CL-TYPE', 'met'],
  ['D8', 'a failed check of the data throws', { 'b.ts': text("  const data = JSON.parse(text);\n  if (!S.safeParse(data).success) throw new Error(`bad: ${text}`);\n  return data.id;") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'a failed check returns before the data is used', { 'b.ts': text("  const r = S.safeParse(JSON.parse(text));\n  if (!r.success) return null;\n  return r.data;") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'a failed check gives a default', { 'b.ts': text("  try {\n    return S.parse(JSON.parse(text));\n  } catch {\n    return {};\n  }") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'each try of a loop is checked', { 'b.ts': call("  await writeFile('x', q);\n  for (;;) {\n    const { text } = await generateText({ model, prompt: q });\n    const r = S.safeParse(JSON.parse(text));\n    if (r.success) return r.data;\n  }") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'the text is saved before the check', { 'b.ts': text("  await writeFile('raw', text);\n  return S.parse(JSON.parse(text));") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'the text is logged, then checked', { 'b.ts': text("  console.log(text);\n  return S.parse(JSON.parse(text));") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'the data is logged, then checked', { 'b.ts': text("  const data = JSON.parse(text);\n  if (!data) return null;\n  console.log('got', JSON.stringify(data.id));\n  S.parse(data);\n  return data;") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'the data is read in a try, then checked', { 'b.ts': text("  let data;\n  try {\n    data = JSON.parse(text);\n  } catch {\n    return null;\n  }\n  return S.parse(data);") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'the data is checked in one branch only', { 'b.ts': text("  if (q) S.parse(JSON.parse(text));\n  return JSON.parse(text);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'the data is used before the check', { 'b.ts': text("  await writeFile('y', JSON.parse(text).a);\n  return S.parse(JSON.parse(text));") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'the data in a const is used before the check', { 'b.ts': text("  const data = JSON.parse(text);\n  await writeFile('y', data.a);\n  return S.parse(data);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a failed check of the data is caught and forgotten', { 'b.ts': text("  try {\n    S.parse(JSON.parse(text));\n  } catch {}\n  return JSON.parse(text);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a rejected check of the text is caught and forgotten', { 'b.ts': text("  S.parseAsync(text).catch(() => {});\n  return JSON.parse(text);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a failed check of the data is only logged', { 'b.ts': text("  const data = JSON.parse(text);\n  const r = S.safeParse(data);\n  if (!r.success) console.warn(r.error);\n  return data;") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'a field of the data is looked at before the check', { 'b.ts': text("  const data = JSON.parse(text);\n  if (data.error) return null;\n  return S.parse(data);") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'a failed check gives the text itself', { 'b.ts': text("  try {\n    return S.parse(JSON.parse(text));\n  } catch {\n    return text;\n  }") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'only the count of tokens is checked', { 'b.ts': text("  S.parse(usage);\n  return text;") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'JSON of any shape is asked for', { 'b.ts': shaped('Output.json()') }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'JSON of any shape is asked for, then checked', { 'b.ts': shaped('Output.json()').replace('output.id', 'S.parse(output)') }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'an object with a schema is asked for', { 'b.ts': shaped('Output.object({ schema: S })') }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'the kind of output is passed in', { 'b.ts': shaped('S.output') }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'tools and an output that is passed in', { 'a.ts': LOCAL, 'b.ts': shaped('S.output, tools: { q }') }, 'b.ts', 'LR7-schema-tools', 'unknown'],
  ['D8', 'an object is asked for without a schema', { 'b.ts': shaped("'no-schema'").replaceAll('generateText', 'generateObject').replaceAll('output }', 'object: output }') }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a JSON answer is used before the check', { 'b.ts': shaped('Output.json()', "  await writeFile('y', output.path);\n  return S.parse(output);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a JSON answer in another const is used before the check', { 'b.ts': shaped('Output.json()', "  const data = output;\n  await writeFile('y', data.path);\n  return S.parse(data);") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a JSON answer is checked in one branch only', { 'b.ts': shaped('Output.json()', "  if (q) S.parse(output);\n  return output.id;") }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'a field of a JSON answer is looked at before the check', { 'b.ts': shaped('Output.json()', "  if (output.error) return null;\n  return S.parse(output);") }, 'b.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'a JSON answer is tested for nothing, then checked', { 'b.ts': shaped('Output.json()', "  if (!output) throw new Error('none');\n  console.log(output);\n  S.parse(output);\n  return output;") }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'an answer without a schema is used before the check', { 'b.ts': call("  const res = await generateObject({ model, output: 'no-schema', prompt: q });\n  await writeFile('y', res.object.path);\n  return S.parse(res.object);").replace('generateText', 'generateObject') }, 'b.ts', 'CL-TYPE', 'gap'],
  ['D8', 'only the count of tokens is read before the check', { 'b.ts': call("  const res = await generateObject({ model, output: 'no-schema', prompt: q });\n  await writeFile('y', res.usage.totalTokens);\n  return S.parse(res.object);").replace('generateText', 'generateObject') }, 'b.ts', 'CL-TYPE', 'met'],
  ['D8', 'an agent runs here, output checked in one branch only', { 'a.ts': agent(`${RUN}  if (q) S.parse(JSON.parse(r.stdout));\n  return JSON.parse(r.stdout);`) }, 'a.ts', 'CL-TYPE', 'gap'],
  ['D8', 'an agent runs here, only its exit code is checked', { 'a.ts': agent(`${RUN}  S.parse(r.status);\n  return JSON.parse(r.stdout);`) }, 'a.ts', 'CL-TYPE', 'gap'],
  ['D8', 'an agent is started, only its process is checked', { 'a.ts': named("  const c = spawn('claude', ['-p', q]);\n  return S.parse(c.pid);") }, 'a.ts', 'CL-TYPE', 'unknown'],
  ['D8', 'an agent is started, its process object is checked', { 'a.ts': named("  const c = spawn('claude', ['-p', q]);\n  return S.parse(c);") }, 'a.ts', 'CL-TYPE', 'unknown'],
  ['D2', 'the caller limits the input of a local call', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: q });'), 'c.ts': "import { go } from './b';\nexport const ask = (q) => go(m, truncateToTokens(q, 9), S);\n" }, 'b.ts', BUDGET, 'unknown'],
  ['D13', 'a cloud client behind a key check', { 'a.ts': LOCAL, 'b.ts': "import { createAnthropic } from '@ai-sdk/anthropic';\nimport { generateText } from 'ai';\nconst anthropic = key ? createAnthropic({ apiKey: key }) : null;\nexport const go = (q) => generateText({ model: anthropic(id), prompt: q });\n" }, 'b.ts', BUDGET, 'not-applicable'],
  ['D13', 'a client that may be the local one', { 'b.ts': "import { createOpenAI } from '@ai-sdk/openai';\nimport { createAnthropic } from '@ai-sdk/anthropic';\nimport { generateText } from 'ai';\nconst any = cloud ? createAnthropic({}) : createOpenAI({ baseURL: 'http://localhost:11434/v1' });\nexport const go = (q) => generateText({ model: any(id), prompt: q });\n" }, 'b.ts', BUDGET, 'gap'],
  ['D11', 'a file that acts imports a type from the call', { 'b.ts': `${call('  return generateText({ model, prompt: q });').replace("import { writeFile } from 'node:fs/promises';", '')}export type R = 1;`, 'c.ts': ACTS("import type { R } from './b';") }, 'b.ts', 'CL-GATE', 'not-applicable'],
  ['D11', 'a file that acts imports the call', { 'b.ts': call('  return generateText({ model, prompt: q });').replace("import { writeFile } from 'node:fs/promises';", ''), 'c.ts': ACTS("import { go } from './b';") }, 'b.ts', 'CL-GATE', 'gap'],
  ['D4', 'a CI test imports only a type by a path alias', { ...SERVER, [WF]: CI, 's.test.ts': "import type { X } from '@/server/index';\n" }, 'src/server/index.ts', 'CL-GATE', 'gap'],
  ['D14', 'a model address that only an eval uses', { 'package.json': pkg({ eval: 'tsx e.ts' }), 'e.ts': "import './llm';\n", 'llm.ts': ADDRESS }, 'llm.ts', 'CL-JUDGE', 'not-applicable'],
  ['D14', 'a model address that the app gets by an alias', { 'package.json': pkg({ eval: 'tsx e.ts' }), 'e.ts': "import './llm';\n", 'llm.ts': ADDRESS, 'app.ts': "import { url } from '@/llm';\n" }, 'llm.ts', 'CL-JUDGE', 'gap'],
  ['D14', 'a model address in a package that the app imports', { 'package.json': pkg({ eval: 'tsx e.ts' }), 'e.ts': "import './packages/llm/src/index';\n", 'packages/llm/package.json': '{"name":"@me/llm"}', 'packages/llm/src/index.ts': ADDRESS, 'app/package.json': '{"dependencies":{"@me/llm":"workspace:*"}}', 'app/a.ts': "import { url } from '@me/llm';\n" }, 'packages/llm/src/index.ts', 'CL-JUDGE', 'gap'],
  ['D14', 'a model address with the name of a module of Node', { 'package.json': pkg({ eval: 'tsx e.ts' }), 'e.ts': "import './evals/http';\n", 'evals/http.ts': ADDRESS, 'app.ts': "import http from 'http';\nimport { x } from 'node:http';\n" }, 'evals/http.ts', 'CL-JUDGE', 'not-applicable'],
  ['D14', 'a model address with the name of an installed package', { 'package.json': '{"scripts":{"eval":"tsx e.ts"},"devDependencies":{"ollama":"1"}}', 'e.ts': "import './evals/ollama';\n", 'evals/ollama.ts': ADDRESS, 'app.ts': "import ollama from 'ollama';\nimport { x } from 'node:ollama';\n" }, 'evals/ollama.ts', 'CL-JUDGE', 'not-applicable'],
  ['D14', 'a model call in an audit script that the app also imports', { 'package.json': pkg({ audit: 'tsx e.ts' }), 'e.ts': call('  return generateText({ model, prompt: q });'), 'app.ts': "import { go } from './e';\ngo(1);\n" }, 'e.ts', 'CL-JUDGE', 'gap'],
  ['D14', 'the model call inside an eval script', { 'package.json': pkg({ eval: 'tsx e.ts' }), 'e.ts': call('  return generateText({ model, prompt: q });') }, 'e.ts', 'CL-EVAL', 'not-applicable'],
  ['D14', 'a judge that writes its labels', { 'package.json': pkg({ 'eval:judge': 'tsx scripts/judge.ts' }), 'scripts/judge.ts': JUDGE }, 'scripts/judge.ts', 'CL-GATE', 'not-applicable'],
  ['D14', 'product code that only has judge in its name', { 'package.json': pkg({ start: 'tsx src/judge.ts' }), 'src/judge.ts': JUDGE }, 'src/judge.ts', 'CL-GATE', 'gap'],
  ['D14', 'a judge that the app also imports', { 'package.json': pkg({ 'eval:judge': 'tsx judge.ts' }), 'judge.ts': JUDGE, 'app.ts': "import { go } from './judge';\ngo(1);\n" }, 'judge.ts', 'CL-GATE', 'gap'],
];

for (const [defect, name, files, file, requirement, expected] of CASES)
  it(`${defect}: ${name}`, async () => {
    expect(await verdictOf(files, file, requirement)).toBe(expected);
  });
