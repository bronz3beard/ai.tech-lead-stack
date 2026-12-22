import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  assertTlsFolder,
  readTlsFile,
  removeTlsFile,
  writeOutputFile,
  writeTlsFile,
} from '../tls-files';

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

describe('writeOutputFile', () => {
  /** A project, and a victim file and folder beside it. */
  function setUp() {
    const base = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    const root = path.join(base, 'project');
    const victim = path.join(base, 'victim');
    mkdirSync(victim, { recursive: true });
    mkdirSync(root);
    writeFileSync(path.join(base, 'victim.txt'), 'keep');
    return { base, root, victim };
  }

  it('replaces a link at a file in a folder the person named', async () => {
    const { base, root } = setUp();
    const dir = path.join(root, 'reports');
    mkdirSync(dir);
    symlinkSync(path.join(base, 'victim.txt'), path.join(dir, 'r.md'));
    await writeOutputFile({ root, dir, name: 'r.md', data: 'new' });
    expect(readFileSync(path.join(base, 'victim.txt'), 'utf8')).toBe('keep');
    expect(readFileSync(path.join(dir, 'r.md'), 'utf8')).toBe('new');
    rmSync(base, { recursive: true, force: true });
  });

  it('finds .tls through another path to the project, and refuses its link', async () => {
    const { base, root, victim } = setUp();
    symlinkSync(victim, path.join(root, '.tls'));
    const alias = path.join(base, 'alias');
    symlinkSync(root, alias);
    for (const [r, d] of [
      [alias, path.join(root, '.tls', 'x')],
      [root, path.join(alias, '.tls', 'x')],
    ])
      await expect(
        writeOutputFile({ root: r, dir: d, name: 'r.json', data: 'x' })
      ).rejects.toThrow('.tls is a link or a file, not a folder');
    expect(readdirSync(victim)).toEqual([]);
    rmSync(base, { recursive: true, force: true });
  });

  it('refuses a name that is not one file name, and writes nothing', async () => {
    const { base, root, victim } = setUp();
    const dir = path.join(root, 'reports');
    for (const name of ['../../victim/v.txt', 'a/b.json', '..', '.', ''])
      await expect(
        writeOutputFile({ root, dir, name, data: 'x' })
      ).rejects.toThrow(
        new Error(
          `"${name}" is not a file name: it may not be empty, hold a / or be . or ..`
        )
      );
    expect(readdirSync(victim)).toEqual([]);
    expect(existsSync(dir)).toBe(false);
    rmSync(base, { recursive: true, force: true });
  });

  it('treats .TLS as .tls where the file system ignores case', async () => {
    const { base, root, victim } = setUp();
    symlinkSync(victim, path.join(root, '.tls'));
    if (existsSync(path.join(root, '.TLS'))) {
      const dir = path.join(root, '.TLS', 'output');
      await expect(
        writeOutputFile({ root, dir, name: 'r.md', data: 'x' })
      ).rejects.toThrow('is a link or a file, not a folder');
      expect(readdirSync(victim)).toEqual([]);
    }
    rmSync(base, { recursive: true, force: true });
  });
});

describe('readTlsFile', () => {
  /** A project with `.tls/p/`, and a victim file beside it holding a secret. */
  function setUp() {
    const base = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    const root = path.join(base, 'project');
    const victim = path.join(base, 'victim');
    mkdirSync(path.join(root, '.tls', 'p'), { recursive: true });
    mkdirSync(victim);
    writeFileSync(path.join(victim, 'secret.txt'), 'SECRET');
    return { base, root, victim };
  }
  const notAFile = (file: string) =>
    `${file} is not a plain file (a link or a folder, for example): remove or rename it, then try again`;

  it('reads a plain file, and gives undefined for a missing one', async () => {
    const { base, root } = setUp();
    writeFileSync(path.join(root, '.tls', 'p', 'a.json'), '{}');
    await expect(readTlsFile({ root, file: 'p/a.json' })).resolves.toBe('{}');
    await expect(readTlsFile({ root, file: 'p/b.json' })).resolves.toBe(
      undefined
    );
    rmSync(base, { recursive: true, force: true });
  });

  it('refuses a link, a dangling link and a folder in the file place', async () => {
    const { base, root, victim } = setUp();
    const at = (name: string) => path.join(root, '.tls', 'p', name);
    symlinkSync(path.join(victim, 'secret.txt'), at('link.txt'));
    symlinkSync(path.join(victim, 'gone.txt'), at('dangling.txt'));
    mkdirSync(at('folder.json'));
    for (const name of ['link.txt', 'dangling.txt', 'folder.json'])
      await expect(readTlsFile({ root, file: `p/${name}` })).rejects.toThrow(
        new Error(notAFile(at(name)))
      );
    rmSync(base, { recursive: true, force: true });
  });

  it('reads nothing through a linked folder', async () => {
    const { base, root, victim } = setUp();
    symlinkSync(victim, path.join(root, '.tls', 'q'));
    await expect(readTlsFile({ root, file: 'q/secret.txt' })).rejects.toThrow(
      'is a link or a file, not a folder'
    );
    rmSync(base, { recursive: true, force: true });
  });
});

describe('plain messages for odd folders and failed writes', () => {
  it('says an --out-dir, or a name in its path, that is not a folder', async () => {
    const base = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    const dir = path.join(base, 'o');
    writeFileSync(dir, 'a file');
    await expect(
      writeOutputFile({ root: base, dir, name: 'r.json', data: 'x' })
    ).rejects.toThrow(
      new Error(`${dir} is not a folder: remove or rename it, then try again`)
    );
    const below = path.join(dir, 'reports');
    await expect(
      writeOutputFile({ root: base, dir: below, name: 'r.json', data: 'x' })
    ).rejects.toThrow(
      new Error(
        `${below} cannot be made: a name in its path is a file, not a folder; remove or rename it, then try again`
      )
    );
    rmSync(base, { recursive: true, force: true });
  });

  it('leaves no temporary file when the write itself fails', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    async function* failing() {
      yield 'part';
      throw new Error('the data broke off');
    }
    await expect(
      writeTlsFile({ root, file: 'r.md', data: failing() as never })
    ).rejects.toThrow('the data broke off');
    expect(readdirSync(path.join(root, '.tls'))).toEqual(['.gitignore']);
    rmSync(root, { recursive: true, force: true });
  });
});
