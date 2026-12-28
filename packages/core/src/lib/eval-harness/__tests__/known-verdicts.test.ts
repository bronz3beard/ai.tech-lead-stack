import { type Files, graphOf } from './fixtures/graph-of';

type Verdict = 'gap' | 'met' | 'unknown' | 'not-applicable';

/** The verdict the graph gives for one requirement of the touchpoint in `file`. */
async function verdictOf(
  files: Files,
  file: string,
  requirement: string
): Promise<Verdict> {
  const graph = await graphOf(files);
  const t = graph.touchpoints.find((x) => x.file === file);
  if (!t) throw new Error(`no touchpoint in ${file}`);
  if (
    graph.gaps.some(
      (g) => g.touchpointId === t.id && g.requirement === requirement
    )
  )
    return 'gap';
  const lr7 = t.requirements.lr7.find((c) => c.id === requirement);
  if (!lr7 && !t.requirements.required.includes(requirement))
    return 'not-applicable';
  const unseen = lr7
    ? lr7.met === null
    : t.unknown.includes(`control:${requirement}`);
  return unseen ? 'unknown' : 'met';
}

const BUDGET = 'LR7-context-budget';
const prompt = (name: string) =>
  `---\nname: ${name}\nmodes: [mcp]\ntargets: [local]\n---\nDo it.\n`;
const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });
const CI = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n';
const WF = '.github/workflows/ci.yml';
const LOCAL =
  "import { createOpenAI } from '@ai-sdk/openai';\nexport const local = createOpenAI({ baseURL: 'http://localhost:11434/v1' });\n";
const call = (body: string) =>
  `import { generateText } from 'ai';\nimport { writeFile } from 'node:fs/promises';\nexport async function go(model, q, S) {\n${body}\n}\n`;
const SKILLS = {
  '.ai/skills/a.md': prompt('a'),
  '.ai/skills/b.md': prompt('b'),
};

/** `wrong today`: the script gives another answer; the fix removes the mark. */
type Case = [string, string, Files, string, string, Verdict, 'wrong today'?];
// prettier-ignore
const CASES: Case[] = [
  ['D2', 'a prompt has no call to bound', SKILLS, '.ai/skills/a.md', BUDGET, 'not-applicable', 'wrong today'],
  ['D2', 'a local call with an unbounded prompt', { 'a.ts': LOCAL, 'b.ts': call('  return generateText({ model, prompt: q });') }, 'b.ts', BUDGET, 'gap'],
  ['D2', 'a local call with a bounded prompt', { 'a.ts': LOCAL, 'b.ts': call('  const p = truncateToTokens(q, 9);\n  return generateText({ model, prompt: p });') }, 'b.ts', BUDGET, 'met'],
  ['D2', 'a local agent command, whose options no rule reads', { 'a.ts': "export const argv = ['ollama', 'run', 'm', 'q'];\n" }, 'a.ts', BUDGET, 'not-applicable', 'wrong today'],
  ['D3', 'an eval names the prompt', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('.ai/skills', 'a.md');\n" }, '.ai/skills/a.md', 'CL-EVAL', 'met'],
  ['D3', 'an eval names another prompt of the folder', { ...SKILLS, 'package.json': pkg({ eval: 'node e.mjs' }), 'e.mjs': "read('.ai/skills', 'a.md');\n" }, '.ai/skills/b.md', 'CL-EVAL', 'unknown', 'wrong today'],
  ['D3', 'an eval names the prompt by an imported constant', { ...SKILLS, 'package.json': pkg({ eval: 'tsx e.ts' }), 'n.ts': "export const NAME = 'a';\n", 'e.ts': "import { NAME } from './n';\nread('.ai/skills', `${NAME}.md`);\n" }, '.ai/skills/a.md', 'CL-EVAL', 'met'],
  ['D3', 'no eval at all', { ...SKILLS, 'package.json': pkg({}) }, '.ai/skills/a.md', 'CL-EVAL', 'gap'],
  ['D12', 'a CI check runs a program that names the folder', { ...SKILLS, 'package.json': pkg({ 'validate:all': 'bash v.sh' }), [WF]: CI.replace('npm test', 'npm run validate:all'), 'v.sh': './node_modules/.bin/tsx tools/v.ts --check\n', 'tools/v.ts': "read('.ai/skills');\n" }, '.ai/skills/a.md', 'CL-GATE', 'unknown', 'wrong today'],
  ['D12', 'a test names the prompt folder', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI, 'a.test.ts': "check(join(root, '.ai', 'skills'));\n" }, '.ai/skills/a.md', 'CL-GATE', 'unknown', 'wrong today'],
  ['D12', 'nothing names the prompt folder', { ...SKILLS, 'package.json': pkg({ test: 'jest' }), [WF]: CI, 'a.test.ts': 'check(1);\n' }, '.ai/skills/a.md', 'CL-GATE', 'gap'],
  ['D12', 'a validate script names the folder', { ...SKILLS, 'package.json': pkg({ validate: 'v .ai/skills/*.md' }) }, '.ai/skills/a.md', 'CL-TYPE', 'met'],
];

for (const [defect, name, files, file, requirement, expected, open] of CASES)
  (open ? it.failing : it)(`${defect}: ${name}`, async () => {
    expect(await verdictOf(files, file, requirement)).toBe(expected);
  });
