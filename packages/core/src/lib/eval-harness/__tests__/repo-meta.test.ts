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
  await put('packages/a/package.json', '{');
  await put('scripts/v.sh', 'ls .ai/skills\n');
  await put(
    '.ai/hooks/h.json',
    '{"id":"h","action":"block","condition":{"diffContains":["src/**"]}}'
  );
  await put('.ai/hooks/README.md', '# hooks');
  await put(
    '.github/workflows/ci.yml',
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n'
  );
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('readRepoMeta', () => {
  it('reads manifests and names one that does not parse', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect(meta.manifests).toEqual([
      {
        dir: '',
        name: 'app',
        scripts: { 'validate:skills': 'bash scripts/v.sh', eval: 'tsx e.ts' },
      },
    ]);
    expect(meta.problems).toEqual([
      expect.stringMatching(/^packages\/a\/package\.json: not parsed/),
    ]);
  });

  it('reads hooks and workflows', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect(meta.hooks).toEqual([
      {
        file: '.ai/hooks/h.json',
        id: 'h',
        action: 'block',
        diffContains: ['src/**'],
      },
    ]);
    expect(meta.workflows).toEqual([
      {
        file: '.github/workflows/ci.yml',
        pullRequest: true,
        runs: ['npm test'],
      },
    ]);
  });

  it('reads the shell files scripts call', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect([...meta.shellTexts]).toEqual([['scripts/v.sh', 'ls .ai/skills\n']]);
  });
});
