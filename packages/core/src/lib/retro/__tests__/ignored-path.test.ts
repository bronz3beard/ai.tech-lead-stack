/** @jest-environment node */
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { safeRetroPath } from '../ignored-path';

let root: string;
let oldPath: string | undefined;

/** A fake git first on PATH: `check-ignore` exits with $FAKE_GIT_EXIT (128 prints git's message). */
beforeAll(async () => {
  const bin = await mkdtemp(path.join(os.tmpdir(), 'retro-git-'));
  await writeFile(
    path.join(bin, 'git'),
    '#!/bin/sh\n[ "$FAKE_GIT_EXIT" = 128 ] && echo "fatal: not a git repository" >&2\nexit "$FAKE_GIT_EXIT"\n'
  );
  await chmod(path.join(bin, 'git'), 0o755);
  oldPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
});
afterAll(() => {
  process.env.PATH = oldPath;
  delete process.env.FAKE_GIT_EXIT;
});
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'retro-repo-'));
  await mkdir(path.join(root, '.dev-team', 'retro'), { recursive: true });
  await mkdir(path.join(root, 'docs'));
});
const check = (target: string, gitExit = '0') => {
  process.env.FAKE_GIT_EXIT = gitExit;
  return safeRetroPath(target, root);
};

describe('safeRetroPath', () => {
  it('maps git check-ignore: ignored → ok, not ignored, not a repo', async () => {
    const file = '.dev-team/retro/pass.json';
    expect([
      await check(file, '0'),
      await check(file, '1'),
      await check(file, '128'),
    ]).toEqual(['ok', 'not-ignored', 'no-repo']);
  });

  it('refuses anything outside .dev-team, and .dev-team itself', async () => {
    expect([
      await check('docs/x.json'),
      await check('.dev-team/../docs/x.json'),
      await check('.dev-team'),
    ]).toEqual(['escapes', 'escapes', 'escapes']);
  });

  it('accepts a file whose name only starts with ..', async () => {
    expect(await check('.dev-team/..notes.json')).toBe('ok');
  });

  it('rethrows any other git failure', async () => {
    await expect(check('.dev-team/retro/pass.json', '2')).rejects.toBeTruthy();
  });
});
