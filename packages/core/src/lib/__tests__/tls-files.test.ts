import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { assertTlsFolder, removeTlsFile, writeTlsFile } from '../tls-files';

describe('writeTlsFile', () => {
  it('refuses a path that leaves .tls, and writes nothing', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    await expect(
      writeTlsFile({ root, file: '../outside.txt', data: 'x' })
    ).rejects.toThrow('../outside.txt is not a path inside .tls');
    await expect(
      writeTlsFile({ root, file: '/etc/outside.txt', data: 'x' })
    ).rejects.toThrow('/etc/outside.txt is not a path inside .tls');
    expect(existsSync(path.join(root, 'outside.txt'))).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('writeTlsFile onto a folder', () => {
  it('says the file is a folder, and leaves no temporary file', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    const file = path.join(root, '.tls', 'report.md');
    mkdirSync(file, { recursive: true });
    await expect(
      writeTlsFile({ root, file: 'report.md', data: 'x' })
    ).rejects.toThrow(
      new Error(`${file} is a folder: remove or rename it, then try again`)
    );
    expect(readdirSync(path.join(root, '.tls')).sort()).toEqual([
      '.gitignore',
      'report.md',
    ]);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('assertTlsFolder and removeTlsFile', () => {
  /** A project whose `.tls/out` links to a folder holding `v.json`. */
  function linkedProject() {
    const base = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    const root = path.join(base, 'project');
    const victim = path.join(base, 'victim');
    mkdirSync(path.join(root, '.tls'), { recursive: true });
    mkdirSync(victim);
    writeFileSync(path.join(victim, 'v.json'), 'keep');
    symlinkSync(victim, path.join(root, '.tls', 'out'));
    return { base, root, victim };
  }

  it('accepts real or missing folders under .tls', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    await expect(
      assertTlsFolder({ root, dir: path.join(root, '.tls', 'a', 'b') })
    ).resolves.toBeUndefined();
    expect(existsSync(path.join(root, '.tls'))).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });

  it('refuses a linked folder and a folder outside .tls', async () => {
    const { base, root } = linkedProject();
    const dir = path.join(root, '.tls', 'out', 'x');
    await expect(assertTlsFolder({ root, dir })).rejects.toThrow(
      `${path.join(root, '.tls', 'out')} is a link or a file, not a folder: remove or rename it, then try again`
    );
    await expect(assertTlsFolder({ root, dir: base })).rejects.toThrow(
      `${base} is not a folder inside .tls`
    );
    rmSync(base, { recursive: true, force: true });
  });

  it('deletes nothing through a linked folder', async () => {
    const { base, root, victim } = linkedProject();
    await expect(removeTlsFile({ root, file: 'out/v.json' })).rejects.toThrow(
      'is a link or a file, not a folder'
    );
    expect(existsSync(path.join(victim, 'v.json'))).toBe(true);
    rmSync(base, { recursive: true, force: true });
  });

  it('removes a file, or a link in place of one, and ignores a missing one', async () => {
    const { base, root, victim } = linkedProject();
    await removeTlsFile({ root, file: 'out' });
    await removeTlsFile({ root, file: 'gone.json' });
    expect(existsSync(path.join(root, '.tls', 'out'))).toBe(false);
    expect(existsSync(path.join(victim, 'v.json'))).toBe(true);
    rmSync(base, { recursive: true, force: true });
  });
});
