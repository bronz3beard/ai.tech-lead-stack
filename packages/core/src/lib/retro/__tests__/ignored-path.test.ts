/** @jest-environment node */
import { chmod, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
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

  it('refuses a symlinked folder or file on the way, even if git ignores it', async () => {
    await symlink(
      path.join(root, 'docs'),
      path.join(root, '.dev-team', 'link')
    );
    await symlink(
      path.join(root, 'docs', 'x.json'),
      path.join(root, '.dev-team', 'retro', 'f.json')
    );
    expect([
      await check('.dev-team/link/x.json'),
      await check('.dev-team/retro/f.json'),
    ]).toEqual(['escapes', 'escapes']);
  });

  it('refuses .dev-team when it is itself a symlink', async () => {
    const other = await mkdtemp(path.join(os.tmpdir(), 'retro-other-'));
    await mkdir(path.join(other, 'repo'));
    await symlink(
      path.join(root, 'docs'),
      path.join(other, 'repo', '.dev-team')
    );
    expect(
      await safeRetroPath('.dev-team/x.json', path.join(other, 'repo'))
    ).toBe('escapes');
  });

  it('accepts a target whose folders do not exist yet', async () => {
    expect(await check('.dev-team/new/sub/pass.json')).toBe('ok');
  });

  it('rethrows a folder it cannot look into, not treating it as missing', async () => {
    if (process.getuid?.() === 0) return; // root reads through mode 000
    const locked = path.join(root, '.dev-team', 'locked');
    await mkdir(locked, { mode: 0o000 });
    await expect(check('.dev-team/locked/x.json')).rejects.toThrow(/EACCES/);
    await chmod(locked, 0o755);
  });

  it('rethrows any other git failure', async () => {
    await expect(check('.dev-team/retro/pass.json', '2')).rejects.toBeTruthy();
  });
});
