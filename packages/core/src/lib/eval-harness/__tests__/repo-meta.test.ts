import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { OTHER_CI, readRepoMeta } from '../repo-meta';

let root: string;
const put = async (file: string, text: string) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
};
const record = (modelId: string, labelsFile: string) => ({
  judgeFile: 'scripts/judge.ts',
  modelId,
  labelsFile,
  measuredAt: '2026-12-01',
  guards: ['src/chat.ts'],
});

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'eh-meta-'));
  const scripts = { 'validate:skills': 'bash scripts/v.sh', eval: 'tsx e.ts' };
  await put('package.json', JSON.stringify({ name: 'app', scripts }));
  await put('packages/a/package.json', '{');
  await put('scripts/v.sh', 'ls .ai/skills\n');
  await put('e.ts', '');
  await put(
    '.ai/hooks/h.json',
    '{"id":"h","action":"block","condition":{"diffContains":["src/**"]}}'
  );
  await put('.ai/hooks/README.md', '# hooks');
  await put(
    '.github/workflows/ci.yml',
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n'
  );
  await put(
    '.ai/judge-calibration.json',
    JSON.stringify({
      version: 1,
      records: [
        record('a', 'evals/l.jsonl'),
        record('b', 'evals/missing.jsonl'),
      ],
    })
  );
  await put(
    'evals/l.jsonl',
    '{"id":"1","human":true,"judge":true}\n{"id":"2","human":false,"judge":false}\n'
  );
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('readRepoMeta', () => {
  it('reads manifests and names one that does not parse', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect(meta.manifests).toEqual([
      {
        dir: '',
        name: 'app',
        scripts: { 'validate:skills': 'bash scripts/v.sh', eval: 'tsx e.ts' },
      },
    ]);
    expect(meta.problems).toEqual([
      expect.stringMatching(/^packages\/a\/package\.json: not parsed/),
    ]);
  });

  it.each<[string, Record<string, string>, folders: string[]]>([
    ['git does', { '.git/HEAD': 'ref: refs/heads/main\n' }, ['kept']],
    ['there is no git', {}, ['gen', 'kept']],
  ])('counts no package.json that git ignores: %s', async (_, git, folders) => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-ignored-'));
    // The ignore list of whoever runs the test says nothing here.
    const home = jest.spyOn(os, 'homedir').mockReturnValue(own);
    const manifestFiles = ['gen/package.json', 'kept/package.json'];
    const files = {
      ...git,
      '.gitignore': '/gen/\n',
      ...Object.fromEntries(
        manifestFiles.map((f) => [f, '{"scripts":{"test":"jest"}}'])
      ),
    };
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(own, file)), { recursive: true });
      await writeFile(path.join(own, file), text);
    }
    const meta = await readRepoMeta({ root: own, manifestFiles });
    home.mockRestore();
    await rm(own, { recursive: true, force: true });
    expect(meta.manifests.map((m) => m.dir)).toEqual(folders);
    expect(meta.problems).toEqual(
      folders.includes('gen')
        ? []
        : ['gen/package.json: not counted (git seems to ignore it)']
    );
  });

  it('reads hooks and workflows', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect(meta.hooks).toEqual([
      {
        file: '.ai/hooks/h.json',
        id: 'h',
        action: 'block',
        diffContains: ['src/**'],
      },
    ]);
    expect(meta.workflows).toEqual([
      {
        file: '.github/workflows/ci.yml',
        pullRequest: true,
        runs: ['npm test'],
        steps: [{ run: 'npm test', dir: '', sure: true }],
        unread: [],
      },
    ]);
  });

  it('names hooks and workflows that do not parse', async () => {
    const bad = await mkdtemp(path.join(os.tmpdir(), 'eh-bad-'));
    await mkdir(path.join(bad, '.ai/hooks'), { recursive: true });
    await mkdir(path.join(bad, '.github/workflows'), { recursive: true });
    await writeFile(path.join(bad, '.ai/hooks/h.json'), '{');
    await writeFile(path.join(bad, '.github/workflows/w.yml'), 'jobs: 1\n');
    const meta = await readRepoMeta({ root: bad, manifestFiles: [] });
    await rm(bad, { recursive: true, force: true });
    expect(meta.problems).toEqual([
      expect.stringMatching(/^\.ai\/hooks\/h\.json: not parsed \(/),
      expect.stringMatching(/^\.github\/workflows\/w\.yml: not parsed \(/),
    ]);
  });

  it('reads the shell files scripts call', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect([...meta.shellTexts]).toEqual([['scripts/v.sh', 'ls .ai/skills\n']]);
  });

  it('reads the shell files pull requests run', async () => {
    const files = {
      '.github/workflows/w.yml':
        'on: pull_request\njobs:\n  t:\n    steps:\n      - run: ./go.sh\n        working-directory: tools\n',
      '.github/workflows/x.yml':
        'on: push\njobs:\n  t:\n    steps:\n      - run: bash other.sh\n',
      'tools/go.sh': 'bash in.sh\n',
      'tools/in.sh': 'node v.mjs\n',
      'other.sh': 'ls\n',
    };
    const dir = await mkdtemp(path.join(os.tmpdir(), 'eh-step-'));
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
      await writeFile(path.join(dir, file), text);
    }
    const meta = await readRepoMeta({ root: dir, manifestFiles: [] });
    await rm(dir, { recursive: true, force: true });
    expect([...meta.shellTexts.keys()]).toEqual(['tools/go.sh', 'tools/in.sh']);
  });

  it('names a shell file or a workflow that it cannot read, and goes on', async () => {
    const outside = path.join(root, 'outside.sh');
    await writeFile(outside, 'ls .ai/skills');
    const repo = path.join(root, 'odd');
    await mkdir(path.join(repo, 'folder.sh'), { recursive: true });
    await mkdir(path.join(repo, '.github/workflows/old.yml'), {
      recursive: true,
    });
    await writeFile(path.join(repo, 'plain.sh'), 'ls .ai/skills');
    const links = {
      'inside.sh': 'plain.sh',
      'loop.sh': 'loop.sh',
      'outside.sh': outside,
      'zero.sh': '/dev/zero',
    };
    for (const [link, to] of Object.entries(links))
      await symlink(to, path.join(repo, link));
    const long = `${'a'.repeat(400)}.sh`;
    // prettier-ignore
    const names = ['folder.sh', 'plain.sh', ...Object.keys(links), long, 'gone.sh', 'plain.sh/in.sh'];
    const scripts = Object.fromEntries(names.map((n) => [n, `bash ${n}`]));
    await writeFile(
      path.join(repo, 'package.json'),
      JSON.stringify({ scripts })
    );
    const meta = await readRepoMeta({
      root: repo,
      manifestFiles: ['package.json'],
    });
    expect([...meta.shellTexts]).toEqual([
      ['inside.sh', 'ls .ai/skills'],
      ['plain.sh', 'ls .ai/skills'],
    ]);
    expect(meta.problems.sort()).toEqual([
      '.github/workflows/old.yml: not read (EISDIR)',
      `${long.slice(0, 80)}…: not read (ENAMETOOLONG)`,
      'folder.sh: not read (not a plain file)',
      'loop.sh: not read (ELOOP)',
      'outside.sh: not read (a link out of the repository)',
      'package.json: "gone.sh" is not counted (gone.sh is not there)',
      'package.json: "plain.sh/in.sh" is not counted (plain.sh/in.sh is not there)',
      'zero.sh: not read (a link out of the repository)',
    ]);
  });

  it('reads the calibration and its labels', async () => {
    const meta = await readRepoMeta({
      root,
      manifestFiles: ['package.json', 'packages/a/package.json'],
    });
    expect(meta.calibration.map((r) => r.modelId)).toEqual(['a', 'b']);
    expect([...meta.labels]).toEqual([
      [
        'evals/l.jsonl',
        [
          { id: '1', human: true, judge: true },
          { id: '2', human: false, judge: false },
        ],
      ],
      ['evals/missing.jsonl', null],
    ]);
  });

  it('names CI configs other than GitHub Actions, unread', async () => {
    const other = await mkdtemp(path.join(os.tmpdir(), 'eh-ci-'));
    for (const f of [...OTHER_CI].reverse()) {
      await mkdir(path.dirname(path.join(other, f)), { recursive: true });
      await writeFile(path.join(other, f), '');
    }
    const meta = await readRepoMeta({ root: other, manifestFiles: [] });
    await rm(other, { recursive: true, force: true });
    expect(OTHER_CI).toHaveLength(22);
    expect(meta.problems).toEqual(
      OTHER_CI.map(
        (f) =>
          `${f}: CI config not read (only .github/workflows is), so its gates are not detected`
      )
    );
  });

  it('is empty for a repo without any of these files', async () => {
    const bare = await mkdtemp(path.join(os.tmpdir(), 'eh-bare-'));
    const meta = await readRepoMeta({ root: bare, manifestFiles: [] });
    await rm(bare, { recursive: true, force: true });
    expect(meta).toEqual({
      manifests: [],
      hooks: [],
      workflows: [],
      shellTexts: new Map(),
      calibration: [],
      labels: new Map(),
      otherCi: [],
      problems: [],
    });
  });

  it('names files that are not JSON without a part of their text', async () => {
    const own = await mkdtemp(path.join(os.tmpdir(), 'eh-bad-'));
    await mkdir(path.join(own, '.ai/hooks'), { recursive: true });
    for (const file of [
      'package.json',
      '.ai/hooks/h.json',
      '.ai/judge-calibration.json',
    ])
      await writeFile(path.join(own, file), '{"pin": zzMADEUPzz}');
    const meta = await readRepoMeta({
      root: own,
      manifestFiles: ['package.json'],
    });
    await rm(own, { recursive: true, force: true });
    expect(meta.problems).toEqual([
      'package.json: not parsed (not JSON)',
      '.ai/hooks/h.json: not parsed (not JSON)',
      '.ai/judge-calibration.json: not parsed (not JSON)',
    ]);
  });

  it('lists an invalid calibration file or label line as a problem', async () => {
    await put('.ai/judge-calibration.json', '{"version":2}');
    const meta = await readRepoMeta({ root, manifestFiles: [] });
    expect(meta.calibration).toEqual([]);
    expect(meta.problems).toEqual([
      expect.stringMatching(/^\.ai\/judge-calibration\.json: not parsed/),
    ]);
  });
});
