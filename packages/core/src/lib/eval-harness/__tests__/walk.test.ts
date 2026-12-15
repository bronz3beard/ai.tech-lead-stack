import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { walk } from '../walk';

const FILES = [
  'src/b.mjs',
  'src/a.ts',
  'src/__tests__/a.test.ts',
  'src/c.spec.ts',
  'src/d.test.ts',
  'node_modules/x/i.js',
  'dist/out.js',
  '.git/hooks/h.js',
  '.next/x.js',
  '.ai/skills/s.md',
  '.ai/skills/README.md',
  'docs/x.md',
  'tools/x.py',
  'tools/y.py',
  'svc/main.go',
  'svc/go.mod',
  '.venv/lib/site.py',
  'svc/vendor/dep.go',
  'package.json',
  'packages/x/package.json',
  'node_modules/y/package.json',
];

describe('walk', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-walk-'));
    for (const f of FILES) {
      await mkdir(path.dirname(path.join(root, f)), { recursive: true });
      await writeFile(path.join(root, f), '');
    }
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('lists code, test, manifest and prompt files sorted, skipping build and dependency dirs', async () => {
    const { stack, ...lists } = await walk(root);
    expect(lists).toEqual({
      code: ['src/a.ts', 'src/b.mjs'],
      tests: ['src/__tests__/a.test.ts', 'src/c.spec.ts', 'src/d.test.ts'],
      manifests: ['package.json', 'packages/x/package.json'],
      prompts: ['.ai/skills/README.md', '.ai/skills/s.md'],
    });
    expect(stack.map((l) => [l.id, l.files, l.manifests])).toEqual([
      ['typescript-javascript', 5, ['package.json', 'packages/x/package.json']],
      ['python', 2, []],
      ['go', 1, ['svc/go.mod']],
    ]);
  });
});
