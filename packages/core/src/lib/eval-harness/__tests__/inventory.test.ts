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
};

const EXPECTED = [
  'src/chat.ts#generateText:1 dynamic local retry=true blast=1 src/chat.ts',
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
});
