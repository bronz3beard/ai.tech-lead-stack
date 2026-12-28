import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildInventory } from '../inventory';
import type { Touchpoint } from '../inventory-schema';

const REPO: Record<string, string> = {
  'src/registry.ts': `import { createOpenAI } from '@ai-sdk/openai';
export const local = createOpenAI({ baseURL: process.env.LOCAL_MODEL_ENDPOINT });`,
  'src/chat.ts': `import { generateText } from 'ai';
import { writeFile } from 'node:fs/promises';
export async function chat(model, tools) {
  await writeFile('log.txt', '');
  for (let i = 0; i < 2; i++) try { return await generateText({ model, tools }); } catch {}
}`,
  // A type says nothing about what a file does: neither import counts.
  'src/reply.ts': "import type { ask } from './pure';\nfetch(u);",
  'src/server.ts': `import { run } from './handlers/run.js';
import { type Saved } from './save';
server.setRequestHandler(CallToolRequestSchema, run);`,
  'src/handlers/run.ts': 'export const run = () => fetch(u);',
  // No effect of its own; what its importer does with the answer counts.
  'src/pure.ts': `import { generateText } from 'ai';
export const ask = (model) => generateText({ model });`,
  'src/save.ts': `import { writeFile } from 'node:fs/promises';
import { ask } from './pure';
export const save = async (m) => writeFile('a.txt', (await ask(m)).text);`,
  'src/far.ts': "import './save';\nfetch(u);",
  'src/pure.test.ts': "import './pure';\nfetch(u);",
  '.ai/skills/s.md': '---\nname: s\ntargets: [local]\n---',
};

const EXPECTED = [
  '.ai/skills/s.md#prompt:s dynamic local retry=false blast=0 ',
  'src/chat.ts#generateText:1 dynamic local retry=true blast=1 src/chat.ts',
  'src/pure.ts#generateText:1 dynamic local retry=false blast=1 src/save.ts',
  'src/server.ts#mcp-tools:1 dynamic - retry=false blast=2 src/handlers/run.ts',
];

const summary = (t: Touchpoint) =>
  `${t.id} ${t.provider.locality} ${t.provider.candidates?.map((c) => c.locality).join() ?? '-'} retry=${t.hasRetry} blast=${t.blast} ${t.blastSignals.map((s) => s.file).join()}`;

describe('buildInventory', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-inv-'));
    for (const [f, text] of Object.entries(REPO)) {
      await mkdir(path.dirname(path.join(root, f)), { recursive: true });
      await writeFile(path.join(root, f), text);
    }
  });
  afterAll(() => rm(root, { recursive: true, force: true }));
  it('joins the detectors into one sorted, schema-valid inventory', async () => {
    const inv = await buildInventory({ root, mode: 'script-only' });
    expect(inv.touchpoints.map(summary)).toEqual(EXPECTED);
  });
  it('stays fast on a Python file with many AI calls', async () => {
    const one = `\ndef ask_N(q):\n    return client.responses.create(model="m", input=q)\n`;
    const all = Array.from({ length: 2_000 }, (_, i) =>
      one.replace('N', `${i}`)
    );
    const long = path.join(root, 'long');
    await mkdir(long);
    const start = 'from openai import OpenAI\n\nclient = OpenAI()\n';
    await writeFile(path.join(long, 'a.py'), start + all.join(''));
    const started = process.threadCpuUsage();
    const inv = await buildInventory({ root: long, mode: 'script-only' });
    const { user, system } = process.threadCpuUsage(started);
    expect(inv.touchpoints).toHaveLength(2_000);
    expect((user + system) / 1_000).toBeLessThan(4_000);
  });
});
