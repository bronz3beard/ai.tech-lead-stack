import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runHarness } from '../run-harness';
import { ladderV1 } from './fixtures/inputs';

let root: string;
const put = async (file: string, text: string) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
};

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'eh-run-'));
  await put(
    'src/chat.ts',
    "import { generateText } from 'ai';\nexport const go = (model) => generateText({ model });\n"
  );
  await put('src/chat.test.ts', "import { go } from './chat';\ngo;\n");
  await put('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
});
afterAll(() => rm(root, { recursive: true, force: true }));

const now = new Date('2026-12-14T09:30:00Z');

describe('runHarness', () => {
  it('builds the graph of a repo: touchpoints and controls', async () => {
    const graph = await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now,
    });
    expect(graph.generatedAt).toBe('2026-12-14T09:30:00.000Z');
    expect(graph.touchpoints.map((t) => [t.id, t.present])).toEqual([
      ['src/chat.ts#generateText:1', ['CL-TEST']],
    ]);
  });
});
