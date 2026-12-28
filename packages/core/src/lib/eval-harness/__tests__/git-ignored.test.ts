import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { gitIgnores, ignoredBy } from '../git-ignored';

const git = (cwd: string, ...args: string[]) =>
  promisify(execFile)('git', args, { cwd, env: process.env });
/** What git itself says: exit 0 is ignored, 1 is not. */
const askGit = (root: string, file: string) =>
  git(root, 'check-ignore', '-q', '--no-index', '--', file).then(
    () => true,
    (error: { code: number }) => {
      if (error.code === 1) return false;
      throw error;
    }
  );

let root = '';
let home = '';
const saved = { ...process.env };
const write = async (name: string, text = '') => {
  await mkdir(path.dirname(path.join(root, name)), { recursive: true });
  await writeFile(path.join(root, name), text);
};
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'eh-ignored-'));
  // Neither git nor the code here may read the lists of whoever runs the test.
  home = await mkdtemp(path.join(os.tmpdir(), 'eh-home-'));
  jest.spyOn(os, 'homedir').mockReturnValue(home);
  process.env = { ...saved, HOME: home, XDG_CONFIG_HOME: '' };
  await git(root, 'init', '-q');
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
  process.env = saved;
  jest.restoreAllMocks();
});

describe('gitIgnores', () => {
  it.each<[string, Record<string, string>, string, boolean]>([
    ['no ignore file', {}, 'src/a.ts', false],
    ['a name anywhere', { '.gitignore': 'a.ts\n' }, 'src/x/a.ts', true],
    ['a star', { '.gitignore': '*.local.ts\n' }, 'src/a.local.ts', true],
    [
      'a star and a name with a dot first',
      { '.gitignore': '*' },
      '.a.ts',
      true,
    ],
    [
      'a star does not cross folders',
      { '.gitignore': 'src/*.ts' },
      'src/x/a.ts',
      false,
    ],
    ['a path from the top only', { '.gitignore': '/a.ts' }, 'src/a.ts', false],
    [
      'a path with a slash is from the top',
      { '.gitignore': 'x/a.ts' },
      'src/x/a.ts',
      false,
    ],
    ['a folder', { '.gitignore': 'private/\n' }, 'src/private/x/a.ts', true],
    [
      'a folder rule and a file of that name',
      { '.gitignore': 'a.ts/' },
      'a.ts',
      false,
    ],
    ['two stars first', { '.gitignore': '**/x/a.ts' }, 'src/x/a.ts', true],
    ['two stars inside', { '.gitignore': 'src/**/a.ts' }, 'src/a.ts', true],
    ['two stars last', { '.gitignore': 'src/**' }, 'src/x/a.ts', true],
    ['a character class', { '.gitignore': 'a[0-9].ts' }, 'a7.ts', true],
    [
      'a comment and spaces at the end',
      { '.gitignore': '# a.ts\nb.ts  \n' },
      'b.ts',
      true,
    ],
    ['a name that starts with #', { '.gitignore': '\\#a.ts' }, '#a.ts', true],
    ['a file taken back', { '.gitignore': '*.ts\n!a.ts' }, 'a.ts', false],
    [
      'a file in an ignored folder stays ignored',
      { '.gitignore': 'src/\n!src/a.ts' },
      'src/a.ts',
      true,
    ],
    [
      'a list further down wins',
      { '.gitignore': '*.ts', 'src/.gitignore': '!a.ts' },
      'src/a.ts',
      false,
    ],
    [
      'a list further down is about its own folder',
      { 'src/.gitignore': '/a.ts' },
      'src/x/a.ts',
      false,
    ],
    [
      'the private list of the clone',
      { '.git/info/exclude': 'a.ts' },
      'src/a.ts',
      true,
    ],
    [
      'a byte order mark before the first rule',
      { '.gitignore': '\uFEFFa.ts\nb.ts\n' },
      'a.ts',
      true,
    ],
    [
      'a byte order mark in a list further down',
      { 'src/.gitignore': '\uFEFFa.ts\n' },
      'src/a.ts',
      true,
    ],
    [
      'a byte order mark in the private list',
      { '.git/info/exclude': '\uFEFFa.ts\n' },
      'a.ts',
      true,
    ],
  ])('agrees with git: %s', async (_name, files, file, expected) => {
    for (const [name, text] of Object.entries(files)) await write(name, text);
    await write(file);
    expect(await askGit(root, file)).toBe(expected);
    expect(await gitIgnores({ root, file })).toBe(expected);
  });

  it('agrees with git on many files that share the lists', async () => {
    const lists = {
      '.gitignore': '*.key\nbuild/\n/top.ts\n',
      'a/.gitignore': '!b.key\nlocal.ts\n',
      'a/deep/.gitignore': '!local.ts\n',
    };
    for (const [name, text] of Object.entries(lists)) await write(name, text);
    const files = [
      ...['b.key', 'local.ts', 'top.ts', 'build/x.ts', 'c.ts'],
      ...['a/b.key', 'a/c.key', 'a/local.ts', 'a/top.ts', 'a/build/b.key'],
      ...['a/deep/local.ts', 'a/deep/b.key', 'b/local.ts', 'b/b.key'],
    ];
    const isIgnored = await ignoredBy(root);
    const own = await Promise.all(files.map(isIgnored));
    for (const file of files) await write(file);
    const gits = [];
    for (const file of files) gits.push(await askGit(root, file));
    expect(own).toEqual(gits);
    expect(new Set(own).size).toBe(2);
  });

  it('reads the lists above a root that is a folder of the repository', async () => {
    await write('.gitignore', 'packages/app/a.ts');
    await write('packages/app/a.ts');
    const app = path.join(root, 'packages/app');
    expect(await gitIgnores({ root: app, file: 'a.ts' })).toBe(true);
    expect(await gitIgnores({ root: app, file: 'b.ts' })).toBe(false);
  });

  it('agrees with git: a root that is a link into the repository', async () => {
    await write('.gitignore', 'pkg/src/local.ts\n');
    await write('pkg/src/local.ts');
    const link = path.join(home, 'link');
    await symlink(path.join(root, 'pkg'), link);
    for (const [file, expected] of [
      ['src/local.ts', true],
      ['src/other.ts', false],
    ] as const) {
      expect(await askGit(link, file)).toBe(expected);
      expect(await gitIgnores({ root: link, file })).toBe(expected);
    }
  });

  it.each<[string, Record<string, string>, boolean]>([
    ['in the home folder', {}, true],
    ['that the repository overrules', { '.gitignore': '!a.ts\n' }, false],
  ])('agrees with git: a list of the user %s', async (_n, files, expected) => {
    await mkdir(path.join(home, '.config/git'), { recursive: true });
    await writeFile(path.join(home, '.config/git/ignore'), 'a.ts\n');
    for (const [name, text] of Object.entries(files)) await write(name, text);
    await write('src/a.ts');
    expect(await askGit(root, 'src/a.ts')).toBe(expected);
    expect(await gitIgnores({ root, file: 'src/a.ts' })).toBe(expected);
    expect(await gitIgnores({ root, file: 'src/b.ts' })).toBe(false);
  });

  it('reads the private list through the .git file of a worktree', async () => {
    await write('main/.git/worktrees/wt/commondir', '../..\n');
    await write('main/.git/info/exclude', 'a.ts\n');
    await write('wt/.git', `gitdir: ${root}/main/.git/worktrees/wt\n`);
    const wt = path.join(root, 'wt');
    expect(await gitIgnores({ root: wt, file: 'a.ts' })).toBe(true);
    expect(await gitIgnores({ root: wt, file: 'b.ts' })).toBe(false);
  });

  // Git looks at letter case or not, by a setting that is not read here.
  it.each([
    ['a name', 'SECRETS.ts', 'secrets.ts', true],
    ['a star', '*.LOCAL.ts', 'a.local.ts', true],
    ['a folder', 'private/', 'Private/a.ts', true],
    ['a character class', '[A-C].ts', 'b.ts', true],
    ['a class without a letter', '[!A].ts', 'a.ts', true],
    ['a name that is taken back', '*.ts\n!A.ts', 'a.ts', true],
    ['a star that takes back', '*.ts\n!A*.ts', 'a1.ts', true],
    ['a class that takes back', '*.ts\n![![:upper:]].ts', 'A.ts', true],
    // To git this names `x.ts`, not the route file that is called so.
    ['a class written like the name', '*.ts\n![x].ts', '[x].ts', true],
    ['the same case taken back', '*.ts\n!A*.ts', 'A1.ts', false],
  ])(
    'ignores a file in doubt about letter case: %s',
    async (_name, rules, file, expected) => {
      await write('.gitignore', rules);
      expect(await gitIgnores({ root, file })).toBe(expected);
    }
  );

  it('keeps a file ignored when the rule that takes it back is not understood', async () => {
    await write('.gitignore', '*.ts\n!{a,b}.ts\n');
    expect(await gitIgnores({ root, file: 'a.ts' })).toBe(true);
  });
});
