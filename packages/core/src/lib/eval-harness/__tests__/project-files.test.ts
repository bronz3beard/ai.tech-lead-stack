import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readProjectFiles } from '../project-files';
import { readRepoMeta } from '../repo-meta';
import { solutionFor } from '../solutions';
import { walk } from '../walk';
import type { Files } from './fixtures/graph-of';
import { csharp } from './fixtures/kits/csharp';
import { go } from './fixtures/kits/go';
import { java } from './fixtures/kits/java';
import { kotlin } from './fixtures/kits/kotlin';
import { php } from './fixtures/kits/php';
import { python } from './fixtures/kits/python';
import { ruby } from './fixtures/kits/ruby';
import { rust } from './fixtures/kits/rust';

const LANGUAGES = [python, go, java, kotlin, csharp, ruby, php, rust];
const CHECKS = [
  'CL-TYPE',
  'CL-GATE',
  'CL-EVAL',
  'LR7-context-budget',
  'LR7-retry',
];

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'eh-project-'));
  // The ignore list of whoever runs the test says nothing here.
  jest.spyOn(os, 'homedir').mockReturnValue(root);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
  // On a busy computer 2000 files take longer to remove than a test may.
}, 30_000);
async function put(files: Files) {
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(path.join(root, name), text);
  }
}
const read = (...files: string[]) => readProjectFiles({ root, files });
/** The files whose text the recipes for calls in `files` get. */
const namesFor = async (...files: string[]) =>
  (await read(...files)).sources.map((s) => s.file);
const empty = (files: readonly string[]): Files =>
  Object.fromEntries(files.map((f) => [f, '\n']));
/** What to build for each check of a call. */
const recipesFor = (
  file: string,
  project: Awaited<ReturnType<typeof readProjectFiles>>
) =>
  CHECKS.map((requirement) =>
    solutionFor({
      place: { class: 'text-generation', file, line: 1 },
      requirement,
      ...project,
    })
  );

const JVM = [
  'app/pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'gradle/libs.versions.toml',
  'gradle/shared.gradle',
  'gradle/shared.gradle.kts',
  'pom.xml',
  'settings.gradle',
  'settings.gradle.kts',
];
/** By the file of a call: the other files that its recipes read. */
const READ_FOR: [call: string, project: string[]][] = [
  [
    'app/ask.py',
    [
      'Pipfile',
      'libs/a/pyproject.toml',
      'pyproject.toml',
      'requirements.txt',
      'setup.py',
    ],
  ],
  ['ask/ask.go', ['go.mod', 'tools/go.mod']],
  ['src/main/java/shop/Ask.java', JVM],
  ['src/main/kotlin/shop/Ask.kt', JVM],
  [
    'Shop/Ask.cs',
    [
      'Shop.sln',
      'Shop.slnx',
      'Shop/Shop.csproj',
      'tests/Shop.Tests/Shop.Tests.csproj',
    ],
  ],
  ['lib/ask.rb', ['Gemfile', 'gems.rb', 'shop.gemspec']],
  ['src/Ask.php', ['composer.json']],
  [
    'crates/a/src/ask.rs',
    ['Cargo.toml', 'crates/a/Cargo.toml', 'crates/a/src/lib.rs'],
  ],
];
/** What no recipe reads: other code, other settings, texts. */
const OTHERS = [
  'README.md',
  'app/other.py',
  'crates/a/src/other.rs',
  'phpunit.xml',
  'src/other.ts',
  'tsconfig.json',
];

describe('the files a recipe reads', () => {
  beforeEach(() =>
    put(
      empty([...READ_FOR.flatMap(([call, own]) => [call, ...own]), ...OTHERS])
    )
  );

  it.each(READ_FOR)('for %s are its project files', async (call, own) => {
    expect(await namesFor(call)).toEqual([call, ...own].sort());
  });

  it('are those of each language that has a call', async () => {
    expect(await namesFor('ask/ask.go', 'src/Ask.php')).toEqual([
      'ask/ask.go',
      'composer.json',
      'go.mod',
      'src/Ask.php',
      'tools/go.mod',
    ]);
  });

  it.each([['src/other.ts'], ['.claude/agents/a.md'], ['a.swift']])(
    'are none for %s, whose recipes ask for none',
    async (file) => {
      await put(empty([file]));
      expect(await namesFor(file)).toEqual([]);
    }
  );
});

/** Every repository of the kit tests. */
const REPOS = LANGUAGES.flatMap(({ file, code, project, names }) => [
  { file, files: { ...project, [file]: code } as Files },
  ...names.flatMap((n) =>
    n.code === undefined
      ? []
      : [{ file: n.file, files: { ...n.project, [n.file]: n.code } as Files }]
  ),
]);
it.each(REPOS)(
  'the recipes for $file are the same as with every file at hand',
  async ({ file, files }) => {
    const all = { ...empty(OTHERS), ...files };
    await put(all);
    const everything = Object.entries(all).map(([name, text]) => ({
      file: name,
      text,
    }));
    const { sources } = await read(file);
    expect(recipesFor(file, { sources })).toEqual(
      recipesFor(file, { sources: everything })
    );
  }
);

describe('the manifests', () => {
  it('are those that the scan reads', async () => {
    await put({
      'package.json':
        '{"name":"top","scripts":{"test":"jest","gone":"node gone.mjs"}}',
      'packages/a/package.json':
        '{"name":"a","scripts":{},"devDependencies":{"zod":"4"}}',
      'packages/broken/package.json': '{',
      'node_modules/zod/package.json': '{"name":"zod"}',
    });
    const { manifests: manifestFiles } = await walk(root);
    const meta = await readRepoMeta({ root, manifestFiles });
    expect(meta.manifests.map((m) => m.dir)).toEqual(['', 'packages/a']);
    // Its program is not there, so it runs nothing.
    expect(meta.manifests[0].scripts).toEqual({ test: 'jest' });
    const { manifests, sources } = await read('src/ask.ts');
    expect(manifests).toEqual(meta.manifests);
    expect(sources).toEqual([]);
  });

  it('are unknown, not none, when the folder cannot be listed', async () => {
    const files = ['ask/ask.go'];
    const gone = await readProjectFiles({ root: `${root}/gone`, files });
    expect(gone).toEqual({ sources: [] });
    expect(JSON.stringify(recipesFor('src/ask.ts', gone))).toContain(
      'No \\"test\\" script? Add one.'
    );
  });
});

describe('a file that is left out', () => {
  const CALL = 'ask/ask.go';

  it.each([
    ['is too large', () => put({ 'go.mod': ' '.repeat(1_000_001) })],
    ['is no text', () => put({ 'go.mod': 'module a\0' })],
    ['is a link', () => fs.symlink(path.join(root, CALL), `${root}/go.mod`)],
    [
      'is in a linked folder',
      async () => {
        await put({ 'node_modules/a/go.mod': 'module a\n' });
        await fs.symlink(`${root}/node_modules/a`, `${root}/a`);
      },
    ],
    ['is in a skipped folder', () => put({ 'vendor/a/go.mod': 'module a\n' })],
    [
      'cannot be read',
      async () => {
        await put({ 'go.mod': 'module a\n' });
        const { readFile } = fs;
        jest
          .spyOn(fs, 'readFile')
          .mockImplementation((file, ...rest) =>
            String(file).endsWith('go.mod')
              ? Promise.reject(
                  Object.assign(new Error('no'), { code: 'EACCES' })
                )
              : readFile(file, ...rest)
          );
      },
    ],
  ])('%s, and the others are there', async (_, make) => {
    await put({ [CALL]: 'package ask\n' });
    await make();
    expect(await namesFor(CALL)).toEqual([CALL]);
  });

  it('is gone since the scan, also when it holds the call', async () => {
    await put({ 'go.mod': 'module a\n' });
    expect(await namesFor(CALL, '../outside.go')).toEqual(['go.mod']);
  });

  it('has a name of a file with secrets, and is never opened', async () => {
    const call = 'src/main/java/shop/Ask.java';
    const secret = 'gradle/secrets.versions.toml';
    await put(empty([call, secret, 'gradle/libs.versions.toml']));
    const readFile = jest.spyOn(fs, 'readFile');
    expect(await namesFor(call)).toEqual(['gradle/libs.versions.toml', call]);
    expect(readFile.mock.calls.join()).not.toContain('secrets');
  });
});

describe('a file that git ignores', () => {
  const CALL = 'shop/ask/ask.go';
  const FILES: Files = {
    '.git/HEAD': 'ref: refs/heads/main\n',
    [CALL]: 'package ask\n',
    'shop/go.mod': 'module example.com/shop\n',
    'shop/package.json': '{"scripts":{"test":"jest"}}',
    'package.json': '{"scripts":{"test":"vitest"}}',
  };
  const GO = ['shop/ask/ask.go', 'shop/go.mod'];
  const scanned = async () =>
    (await readRepoMeta({ root, manifestFiles: (await walk(root)).manifests }))
      .manifests;

  it.each<[string, Files, sources: string[], packages: string[]]>([
    ['none', {}, GO, ['', 'shop']],
    ['a project file', { '.gitignore': 'go.mod\n' }, [CALL], ['', 'shop']],
    ['the call', { 'shop/ask/.gitignore': '*' }, ['shop/go.mod'], ['', 'shop']],
    ['a package', { 'shop/.gitignore': '/*.json' }, GO, ['']],
    ['a folder', { '.gitignore': 'shop/' }, [], ['']],
    [
      'by the private list',
      { '.git/info/exclude': 'go.mod' },
      [CALL],
      ['', 'shop'],
    ],
    [
      'by the list of the user',
      { '.config/git/ignore': 'go.mod' },
      [CALL],
      ['', 'shop'],
    ],
    [
      'not one that is taken back',
      { '.gitignore': '*.mod\n!go.mod' },
      GO,
      ['', 'shop'],
    ],
  ])('is not opened: %s', async (_, lists, sources, packages) => {
    await put({ ...FILES, ...lists });
    const readFile = jest.spyOn(fs, 'readFile');
    const project = await read(CALL);
    expect(project.sources.map((s) => s.file)).toEqual(sources);
    expect(project.manifests?.map((m) => m.dir)).toEqual(packages);
    const opened = readFile.mock.calls.map(([file]) =>
      path.relative(root, String(file))
    );
    const kept = [
      ...sources,
      ...packages.map((dir) => path.posix.join(dir, 'package.json')),
    ];
    expect(opened.filter((file) => file in FILES).sort()).toEqual(kept.sort());
    expect(await scanned()).toEqual(project.manifests);
  });

  it('is a package for the recipes as it is for the scan when there is no git', async () => {
    const { '.git/HEAD': _, ...files } = FILES;
    await put({ ...files, '.gitignore': '*\n' });
    const { sources, manifests } = await read(CALL);
    expect(manifests?.map((m) => m.dir)).toEqual(['', 'shop']);
    expect(await scanned()).toEqual(manifests);
    expect(sources).toEqual([]);
  });

  it('is none that is opened when a list cannot be read', async () => {
    await put({ ...FILES, 'shop/.gitignore': '' });
    const { readFile } = fs;
    jest
      .spyOn(fs, 'readFile')
      .mockImplementation((file, ...rest) =>
        String(file).endsWith('shop/.gitignore')
          ? Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' }))
          : readFile(file, ...rest)
      );
    const project = await read(CALL);
    expect(project.sources).toEqual([]);
    expect(project.manifests?.map((m) => m.dir)).toEqual(['']);
    expect(await scanned()).toEqual(project.manifests);
  });
});

/** Stands in for a password. */
const SECRET = 'only-for-this-test';
const AT = `https://ci:${SECRET}@example.com/packages`;
/** The project files of every language, each with that password in it. */
const PROJECT: Files = {
  'Cargo.toml': `[package]\nname = "shop"\n\n[registries.own]\ntoken = "${SECRET}"\n`,
  Gemfile: `source "${AT}"\n`,
  Pipfile: `[[source]]\nurl = "${AT}"\n`,
  'Shop.sln': `# ${SECRET}\n`,
  'build.gradle': `credentials { password "${SECRET}" }\n`,
  'composer.json': `{"repositories":[{"type":"composer","url":"${AT}"}]}`,
  'go.mod': `module example.com/shop // ${SECRET}\n\nreplace a => ${AT} v1.0.0\n`,
  'gradle/libs.versions.toml': `[libraries]\nown = "${AT}"\n`,
  'package.json': `{"name":"shop","scripts":{"test":"TOKEN=${SECRET} jest"}}`,
  'pom.xml': `<project><distributionManagement><url>${AT}</url></distributionManagement></project>\n`,
  'pyproject.toml': `[[tool.uv.index]]\nurl = "${AT}"\n`,
  'requirements.txt': `--extra-index-url ${AT}\nopenai\n`,
  'settings.gradle': `// ${SECRET}\n`,
  'shop.gemspec': `# ${SECRET}\n`,
  'src/lib.rs': `const KEY: &str = "${SECRET}";\n`,
};

describe.each(LANGUAGES)('a password in a project file', (rows) => {
  it(`never gets into a recipe for ${rows.file}`, async () => {
    const own = Object.keys(rows.project ?? {}).filter((f) => !PROJECT[f]);
    await put({
      ...PROJECT,
      ...Object.fromEntries(
        own.map((f) => [f, `<Project><!-- ${SECRET} --></Project>\n`])
      ),
      [rows.file]: rows.code,
    });
    const project = await read(rows.file);
    const others = project.sources.filter((s) => s.file !== rows.file);
    expect(others.length).toBeGreaterThan(0);
    for (const { text } of others) expect(text).toContain(SECRET);
    const recipes = JSON.stringify(recipesFor(rows.file, project));
    expect(recipes).not.toContain(SECRET);
    expect(recipes).not.toContain('There is no code here');
  });
});
it('a password in a package.json never gets into a recipe', async () => {
  await put(PROJECT);
  const project = await read('src/ask.ts');
  expect(JSON.stringify(project.manifests)).toContain(SECRET);
  expect(JSON.stringify(recipesFor('src/ask.ts', project))).not.toContain(
    SECRET
  );
});

describe('a large repository', () => {
  const CALLS = Array.from({ length: 500 }, (_, i) => `app/m${i}/ask.py`);
  const spent = (from: NodeJS.CpuUsage) => {
    const { user, system } = process.cpuUsage(from);
    return (user + system) / 1000;
  };
  beforeEach(
    () =>
      put({
        'requirements.txt': 'openai\n',
        ...Object.fromEntries(CALLS.map((f) => [f, python.code])),
        ...empty(Array.from({ length: 1_500 }, (_, i) => `docs/${i}/a.md`)),
      }),
    // On a busy computer 2000 new files take longer than a test may.
    30_000
  );

  it('has each file read once, however many calls it has', async () => {
    const readFile = jest.spyOn(fs, 'readFile');
    const { sources } = await read(...CALLS, ...CALLS);
    expect(sources).toHaveLength(501);
    const opened = readFile.mock.calls.map(([file]) => String(file));
    // So is each ignore list, also one that is not there.
    expect(new Set(opened).size).toBe(opened.length);
    const lists = /\/(?:\.git|\.gitignore|ignore|exclude|commondir)$/;
    expect(opened.filter((file) => !lists.test(file))).toHaveLength(501);
  });

  it('takes little time for its files, and for a recipe of each call', async () => {
    let from = process.cpuUsage();
    const { sources } = await read(...CALLS);
    expect(spent(from)).toBeLessThan(8_000);
    from = process.cpuUsage();
    for (const file of CALLS)
      solutionFor({
        place: { class: 'text-generation', file, line: 1 },
        requirement: 'CL-GATE',
        sources,
      });
    expect(spent(from)).toBeLessThan(8_000);
  });
});
