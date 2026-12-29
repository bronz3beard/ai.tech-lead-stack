import path from 'node:path';

import { readLadderFile } from '../../control-ladder/ladder-file';
import { touchpointClassSchema } from '../inventory-schema';
import { requiredFor } from '../required-controls';
import { type Files, graphOf } from './fixtures/graph-of';
import { SCHEMAS, touchpoint } from './fixtures/inputs';

// prettier-ignore
const LADDER = path.resolve(__dirname, '../../../../../../.ai/control-ladder.json');
/** `[usesSchema, usesTools]` as the detectors set them for each class. */
// prettier-ignore
const FLAGS: Record<string, [boolean, boolean][]> = {
  'structured-output': [[true, false]],
  'tool-use': [[false, true], [true, true]],
};
const HEAD = `import { createOpenAI } from '@ai-sdk/openai';
import { embed, generateObject, generateText } from 'ai';
import { writeFile } from 'node:fs/promises';
const local = createOpenAI({ baseURL: 'http://localhost:11434/v1' });
const model = local('m');
`;
// prettier-ignore
const FILES: Files = {
  'src/ai.ts': `${HEAD}export async function all(q) {
  const prompt = truncate(q);
  const one = await generateText({ model, prompt });
  const two = await pRetry(() => generateObject({ model, prompt: q, schema: S, providerOptions: { ollama: { num_ctx: 9 } } }));
  const vector = await embed({ model, value: q, providerOptions: { ollama: { num_ctx: 9 } } });
  await writeFile('x', prompt);
  return [S.parse(JSON.parse(one.text)), S.parse(vector), two];
}
export const tools = (q) => pRetry(async () => {
  const prompt = truncate(q);
  const r = await generateText({ model, prompt, tools: T });
  return S.parse(r);
});
${SCHEMAS}`,
  'src/ai.test.ts':
    "import { all, tools } from './ai';\nimport './server';\nimport { agent } from './agent';\nit('x', () => { all(); tools(); agent(); });\n",
  'src/agent.ts': `import { spawnSync } from 'node:child_process';
export function agent(q) {
  const argv = ['codex', 'exec', q];
  const r = spawnSync(argv[0], argv.slice(1));
  return S.parse(JSON.parse(r.stdout));
}
${SCHEMAS}`,
  'src/server.ts': `import { writeFile } from 'node:fs/promises';
server.setRequestHandler(CallToolRequestSchema, async (r) => run(S.parse(r.params.arguments)));
${SCHEMAS}`,
  'evals/run.ts':
    "import { all, tools } from '../src/ai';\nif ((await all()) !== 'y' || tools() !== 'y') process.exit(1);\nread('.ai/skills', 'a.md');\n",
  'evals/judge.ts': `import { generateText } from 'ai';\nimport '../src/ai';\ngenerateText({ model: 'judge-1', prompt: 'p' });\n`,
  '.ai/skills/a.md':
    '---\nname: a\nmodes: [mcp]\ntargets: [local]\n---\nDo it.\n',
  '.ai/judge-calibration.json': JSON.stringify({ version: 1, records: [ { judgeFile: 'evals/judge.ts', modelId: 'judge-1', measuredAt: '2026-12-24', labelsFile: 'evals/labels.jsonl', guards: ['src/ai.ts'], }, ], }),
  'evals/labels.jsonl': '{"id":"1","human":true,"judge":true}\n{"id":"2","human":true,"judge":true}\n{"id":"3","human":true,"judge":true}\n{"id":"4","human":false,"judge":false}\n{"id":"5","human":false,"judge":false}\n{"id":"6","human":false,"judge":false}\n',
  'package.json': JSON.stringify({ scripts: { test: 'jest', eval: 'tsx evals/run.ts', 'judge:eval': 'tsx evals/judge.ts', 'validate:skills': 'v .ai/skills/*.md', }, }),
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n      - run: npm run validate:skills\n',
};
/** Pairs nothing can meet yet; the fix for each removes its line. */
const OPEN: string[] = [];

it('every requirement a touchpoint can get is met somewhere', async () => {
  const ladder = await readLadderFile(LADDER);
  const wanted = new Set<string>();
  for (const cls of touchpointClassSchema.options)
    for (const [usesSchema, usesTools] of FLAGS[cls] ?? [[false, false]])
      for (const locality of ['cloud', 'local'] as const) {
        const provider = { name: 'ollama', locality, evidence: 'x' } as const;
        const t = touchpoint({
          class: cls,
          blast: 2,
          usesSchema,
          usesTools,
          provider,
        });
        const r = requiredFor({ touchpoint: t, ladder });
        for (const id of [...r.required, ...r.lr7.map((c) => c.id)])
          wanted.add(`${cls} ${id}`);
      }
  const graph = await graphOf(FILES, ladder);
  const met = new Set(
    graph.touchpoints.flatMap((t) => [
      ...t.present.map((id) => `${t.class} ${id}`),
      ...t.requirements.lr7
        .filter((c) => c.met)
        .map((c) => `${t.class} ${c.id}`),
    ])
  );
  expect([...wanted].filter((p) => !met.has(p)).sort()).toEqual(OPEN);
});
