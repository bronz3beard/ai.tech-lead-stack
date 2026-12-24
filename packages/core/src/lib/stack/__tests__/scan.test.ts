import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { listFiles, scanStack } from '../scan';

const FILES = [
  'svc/b.py',
  'svc/a.py',
  'svc/pyproject.toml',
  'web/index.ts',
  'web/package.json',
  'node_modules/x/index.js',
  '.venv/lib/site.py',
  'target/debug/main.rs',
  'api/obj/Gen.cs',
  '.dev-team/slices/x/.snap/old.ts',
  '.loop-out/run/a.ts',
  '.reflexion-out/a.ts',
  '.tls/output/a.ts',
  '.tmp/npm-package/index.js',
];

describe('listFiles and scanStack', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'stack-scan-'));
    for (const f of FILES) {
      await mkdir(path.dirname(path.join(root, f)), { recursive: true });
      await writeFile(path.join(root, f), '');
    }
    await symlink(path.join(root, 'svc'), path.join(root, 'linked'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('lists files sorted, skipping dependency and toolbox work folders and symlinks', async () => {
    expect(await listFiles(root)).toEqual([
      'svc/a.py',
      'svc/b.py',
      'svc/pyproject.toml',
      'web/index.ts',
      'web/package.json',
    ]);
  });

  it('discovers the stack of a folder', async () => {
    expect(
      (await scanStack(root)).map((l) => [l.id, l.files, l.manifests])
    ).toEqual([
      ['python', 2, ['svc/pyproject.toml']],
      ['typescript-javascript', 1, ['web/package.json']],
    ]);
  });
});
