import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { latestDated, readIfPresent } from '../sources';

describe('latestDated', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-dated-'));
    for (const d of ['2026-12-01', '2026-12-13', 'notes'])
      await mkdir(path.join(root, 'out', d), { recursive: true });
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('picks the latest YYYY-MM-DD folder and ignores other names', async () => {
    expect(await latestDated({ root, dir: 'out', name: 'f.json' })).toBe(
      'out/2026-12-13/f.json'
    );
  });

  it('gives null for a missing folder, and readIfPresent null for a missing file', async () => {
    expect(await latestDated({ root, dir: 'none', name: 'f.json' })).toBeNull();
    expect(await readIfPresent(root, 'out/2026-12-13/f.json')).toBeNull();
  });
});
