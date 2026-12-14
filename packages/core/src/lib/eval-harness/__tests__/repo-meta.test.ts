import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readRepoMeta } from '../repo-meta';

let root: string;
const put = async (file: string, text: string) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
};
beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'eh-meta-'));
  const scripts = { 'validate:skills': 'bash scripts/v.sh', eval: 'tsx e.ts' };
  await put('package.json', JSON.stringify({ name: 'app', scripts }));
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('readRepoMeta', () => {
  it('reads manifests', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json'],
    });
    expect(meta.manifests).toEqual([
      {
        dir: '',
        name: 'app',
        scripts: { 'validate:skills': 'bash scripts/v.sh', eval: 'tsx e.ts' },
      },
    ]);
    expect(meta.problems).toEqual([]);
  });
});
