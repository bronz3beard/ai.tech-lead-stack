import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readRetroEntries } from '../retro-entries';

const SECRET = 'Let the reviewer sandbox write to a worktree-local TMPDIR';
const entry = (id: string, patch: object = {}) => ({
  id,
  tier: 'observation',
  target: 'scripts/resolve-critic.mjs',
  change: SECRET,
  evidence: [
    { path: '.dev-team/friction/f.md', line: 25 },
    { path: 'scripts/resolve-critic.mjs' },
  ],
  verify: 'node --test x',
  status: 'open',
  ...patch,
});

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

  it('reads valid entries, joins by target and evidence paths, and never their text', async () => {
    await mkdir(dir(), { recursive: true });
    await writeFile(
      path.join(dir(), 'RL-b.json'),
      JSON.stringify(entry('RL-b'))
    );
    await writeFile(
      path.join(dir(), 'RL-a.json'),
      JSON.stringify(entry('RL-a', { target: undefined }))
    );
    const result = await readRetroEntries(root);
    expect(result.status).toBe('ok');
    expect(result.entries).toEqual([
      {
        id: 'RL-a',
        file: '.dev-team/retro/entries/RL-a.json',
        status: 'open',
        joinPaths: ['.dev-team/friction/f.md', 'scripts/resolve-critic.mjs'],
      },
      {
        id: 'RL-b',
        file: '.dev-team/retro/entries/RL-b.json',
        status: 'open',
        joinPaths: ['.dev-team/friction/f.md', 'scripts/resolve-critic.mjs'],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain('node --test x');
  });

  it('lists an entry with a path outside the repo as invalid and the source as partial', async () => {
    await mkdir(dir(), { recursive: true });
    await writeFile(
      path.join(dir(), 'RL-a.json'),
      JSON.stringify(entry('RL-a'))
    );
    await writeFile(
      path.join(dir(), 'RL-x.json'),
      JSON.stringify(entry('RL-x', { target: '../x' }))
    );
    await writeFile(
      path.join(dir(), 'RL-y.json'),
      JSON.stringify(entry('RL-y', { evidence: [{ path: '/etc/passwd' }] }))
    );
    const result = await readRetroEntries(root);
    expect(result.status).toBe('partial');
    expect(result.entries.map((e) => e.id)).toEqual(['RL-a']);
    expect(result.errors.map((e) => e.file)).toEqual([
      '.dev-team/retro/entries/RL-x.json',
      '.dev-team/retro/entries/RL-y.json',
    ]);
  });

  it('names a file that is not JSON without a part of its text', async () => {
    await mkdir(dir(), { recursive: true });
    await writeFile(path.join(dir(), 'RL-z.json'), '{"pin": zzMADEUPzz}');
    const { errors } = await readRetroEntries(root);
    expect(errors).toEqual([
      { file: '.dev-team/retro/entries/RL-z.json', errors: ['not JSON'] },
    ]);
  });
});
