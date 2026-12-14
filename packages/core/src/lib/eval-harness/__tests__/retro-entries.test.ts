import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readRetroEntries } from '../retro-entries';

describe('readRetroEntries', () => {
  let root: string;
  const dir = () => path.join(root, '.dev-team/retro/entries');
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-retro-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('is not-enabled when the ledger folder is absent', async () => {
    expect(await readRetroEntries(root)).toEqual({
      status: 'not-enabled',
      entries: [],
      errors: [],
    });
  });

  it('is ok with no entries for an empty ledger folder', async () => {
    await mkdir(dir(), { recursive: true });
    expect(await readRetroEntries(root)).toEqual({
      status: 'ok',
      entries: [],
      errors: [],
    });
  });
});
