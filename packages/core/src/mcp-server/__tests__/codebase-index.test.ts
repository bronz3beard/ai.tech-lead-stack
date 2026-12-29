/** @jest-environment node */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CHUNK_MAX_CHARS,
  ensureRepoMap,
  INDEX_DIR,
  runningBuild,
  SERVER_ERROR_RETRY_DELAY_MS,
  SERVER_SKIP_RETRY_MS,
  SKIP_RETRY_MS,
  writeFileAtomic,
} from '../../lib/code-index/code-index';
import { resolveProject, scopePatterns } from '../../lib/code-index/project';
import { CodebaseHandlers } from '../handlers/codebase';

const text = (r: { content: { text: string }[] }) => r.content[0].text;

/** Letter counts: a deterministic stand-in for a real embedding model. */
const fakeVector = (s: string) => {
  const v = new Array(26).fill(1);
  for (const ch of s.toLowerCase()) {
    const i = ch.charCodeAt(0) - 97;
    if (i >= 0 && i < 26) v[i] += 1;
  }
  return v;
};

const fetchMock = jest.spyOn(globalThis, 'fetch');
/** File chunks the fake Ollama was asked to embed (queries have no newline). */
let filePrompts: string[] = [];

/** 'reject' answers 400; a number answers that HTTP status. */
type Behaviour = (prompt: string) => 'ok' | 'reject' | 'down' | number;

/**
 * Fakes Ollama. File chunks wait for `gate` (when given) so a test can look
 * at a build while it runs, then answer as `behaviour` says; queries (and
 * the build's probe) answer at once, as `queries` says (default ok).
 */
function fakeOllama(
  opts: {
    gate?: Promise<void>;
    behaviour?: Behaviour;
    queries?: Behaviour;
  } = {}
) {
  fetchMock.mockImplementation(async (_url, init) => {
    const { prompt } = JSON.parse(String(init?.body)) as { prompt: string };
    const isFile = prompt.includes('\n');
    if (isFile) {
      filePrompts.push(prompt);
      await opts.gate;
    }
    const how = isFile
      ? (opts.behaviour?.(prompt) ?? 'ok')
      : (opts.queries?.(prompt) ?? 'ok');
    if (how === 'down') {
      throw new TypeError('fetch failed', {
        cause: new Error('connect ECONNREFUSED 127.0.0.1:11434'),
      });
    }
    if (how === 'reject')
      return new Response('input too long', { status: 400 });
    if (typeof how === 'number') return new Response('no', { status: how });
    return new Response(JSON.stringify({ embedding: fakeVector(prompt) }), {
      status: 200,
    });
  });
}

function ollamaFullyDown() {
  fetchMock.mockRejectedValue(
    new TypeError('fetch failed', {
      cause: new Error('connect ECONNREFUSED 127.0.0.1:11434'),
    })
  );
}

const roots: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
  roots.push(dir);
  return dir;
}

const gitIn = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' });

/** A temp git repository (real path) with ignored secrets next to two sources. */
async function makeRepo(): Promise<string> {
  const root = await tempDir('tls-index-');
  gitIn(root, 'init', '-q');
  await writeFile(path.join(root, '.gitignore'), 'secret/\n.env\nlogs/\n');
  await mkdir(path.join(root, 'src'));
  await writeFile(
    path.join(root, 'src/alpha.ts'),
    "export function alphaWidget() {\n  return 'alpha';\n}\n"
  );
  await writeFile(
    path.join(root, 'src/beta.ts'),
    "export const betaHelper = () => 'beta';\n"
  );
  await mkdir(path.join(root, 'secret'));
  await writeFile(
    path.join(root, 'secret/key.ts'),
    "export function leakSecret() {\n  return 'hunter2';\n}\n"
  );
  await mkdir(path.join(root, 'logs'));
  await writeFile(path.join(root, 'logs/run.json'), '{"token": "hunter2"}\n');
  await writeFile(path.join(root, '.env'), 'TOKEN=hunter2\n');
  return root;
}

const handlersFor = (root: string) => new CodebaseHandlers(async () => [root]);

/** Builds the index with a gate, so the ticket is caught before it ends. */
async function buildIndex(
  root: string,
  fake: { behaviour?: Behaviour; queries?: Behaviour } = {}
) {
  let open = () => undefined as void;
  fakeOllama({ gate: new Promise<void>((r) => (open = r)), ...fake });
  await handlersFor(root).handleCodeSearch({ query: 'warm up' });
  const ticket = runningBuild(root);
  open();
  expect(ticket).toBeDefined();
  const outcome = await ticket?.done;
  fakeOllama();
  return outcome;
}

/** Waits until `check` holds (a build reached a point), or fails after 5 s. */
async function until(check: () => boolean) {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) throw new Error('condition not reached in 5 s');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const indexText = (root: string) =>
  readFile(path.join(root, INDEX_DIR, 'index.json'), 'utf8');

beforeEach(() => {
  fetchMock.mockReset();
  filePrompts = [];
});

afterEach(async () => {
  // A test may leave a background build running; let it finish first.
  await Promise.all(roots.map((root) => runningBuild(root)?.done));
});

afterAll(async () => {
  fetchMock.mockRestore();
  await Promise.all(
    roots.map((root) => rm(root, { recursive: true, force: true }))
  );
}, 30_000); // Every test leaves a repository; a busy computer needs over 5 s.

describe('repo_map', () => {
  it('builds the map when there is no index, in a self-ignoring folder', async () => {
    const root = await makeRepo();
    const r = await handlersFor(root).handleRepoMap({});
    expect(r.isError).toBe(false);
    expect(text(r).startsWith(`project: ${root} (from client root)\n`)).toBe(
      true
    );
    expect(text(r)).toContain('src/alpha.ts:\n  export function alphaWidget()');
    expect(text(r)).toContain(
      'src/beta.ts:\n  export const betaHelper = () =>'
    );
    expect(
      await readFile(path.join(root, INDEX_DIR, '.gitignore'), 'utf8')
    ).toBe('*\n');
    expect(gitIn(root, 'ls-files', '-o', '--exclude-standard')).not.toContain(
      INDEX_DIR
    );
    expect(fetchMock).not.toHaveBeenCalled(); // the map needs no embeddings
  });

  it('takes null in an optional field as not given, as the other tools do', async () => {
    const root = await makeRepo();
    ollamaFullyDown();
    const handlers = handlersFor(root);
    const search = await handlers.handleCodeSearch({
      query: 'alphaWidget',
      k: null,
    });
    for (const r of [
      await handlers.handleRepoMap({ tokenBudget: null }),
      await handlers.handleDiscoverStack({ root: null }),
      search,
    ])
      expect(r.isError).toBe(false);
    const refused = await handlers.handleCodeSearch({ query: null });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain('at query');
  });

  it('reads changed, new and removed files again before answering', async () => {
    const root = await makeRepo();
    const handlers = handlersFor(root);
    await handlers.handleRepoMap({});
    await writeFile(
      path.join(root, 'src/beta.ts'),
      'export function betaRenamed(input: string) {\n  return input;\n}\n'
    );
    await writeFile(path.join(root, 'src/gamma.ts'), 'export class Gamma {}\n');
    await rm(path.join(root, 'src/alpha.ts'));
    const map = text(await handlers.handleRepoMap({}));
    expect(map).toContain('export function betaRenamed(input: string)');
    expect(map).toContain('export class Gamma');
    expect(map).not.toContain('betaHelper');
    expect(map).not.toContain('alphaWidget');
  });

  it('answers from memory and names the cause when the map cannot be saved (M7)', async () => {
    const root = await makeRepo();
    const handlers = handlersFor(root);
    await handlers.handleRepoMap({});
    const dir = path.join(root, INDEX_DIR);
    await chmod(dir, 0o500);
    try {
      await writeFile(
        path.join(root, 'src/alpha.ts'),
        'export function alphaRenamed() {}\n'
      );
      const r = await handlers.handleRepoMap({});
      expect(r.isError).toBe(false);
      expect(text(r)).toContain('export function alphaRenamed()');
      expect(text(r)).toMatch(/map not saved \(EACCES/);
    } finally {
      await chmod(dir, 0o700);
    }
  });

  it('does not keep an index in a linked or git-tracked .tls-index (M6)', async () => {
    const linked = await makeRepo();
    const elsewhere = await tempDir('tls-elsewhere-');
    await symlink(elsewhere, path.join(linked, INDEX_DIR));
    const fromLink = text(await handlersFor(linked).handleRepoMap({}));
    expect(fromLink).toContain('index folder not used:');
    expect(fromLink).toContain('is a symbolic link or not a folder');
    expect(fromLink).toContain('src/alpha.ts:');
    ollamaFullyDown();
    const search = text(
      await handlersFor(linked).handleCodeSearch({ query: 'alphaWidget' })
    );
    expect(search).toContain('semantic index is not kept');
    expect(search).toContain('src/alpha.ts:1:');
    expect(await readdir(elsewhere)).toEqual([]);

    const tracked = await makeRepo();
    await mkdir(path.join(tracked, INDEX_DIR));
    await writeFile(path.join(tracked, INDEX_DIR, 'old.json'), '{}');
    gitIn(tracked, 'add', '-f', `${INDEX_DIR}/old.json`);
    const fromTracked = text(await handlersFor(tracked).handleRepoMap({}));
    expect(fromTracked).toContain('git tracks files in');
    expect(fromTracked).toContain('src/alpha.ts:');
    expect(await readdir(path.join(tracked, INDEX_DIR))).toEqual(['old.json']);
  });

  it('counts files over the size cap in both tools (M4)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/huge.ts'),
      `export const huge = '${'x'.repeat(300 * 1024)}';\n`
    );
    const map = text(await handlersFor(root).handleRepoMap({}));
    ollamaFullyDown();
    const search = text(
      await handlersFor(root).handleCodeSearch({ query: 'huge' })
    );
    for (const output of [map, search]) {
      expect(output).toContain('skipped: 1 over 262144 bytes');
      expect(output).toContain('fix: read a large file with read_region'); // F8
    }
    expect(map).not.toContain('src/huge.ts');
  });

  it('says in both tools when the file cap was hit, after the size filter (M4)', async () => {
    const root = await makeRepo();
    await mkdir(path.join(root, 'many'));
    const names = Array.from({ length: 20_001 }, (_, i) => `f${i}.ts`);
    for (let i = 0; i < names.length; i += 1000) {
      await Promise.all(
        names
          .slice(i, i + 1000)
          .map((n) =>
            writeFile(path.join(root, 'many', n), 'export const a = 1;\n')
          )
      );
    }
    // Over-size files do not take places under the cap.
    await writeFile(path.join(root, 'aaa-huge.ts'), 'x'.repeat(300 * 1024));
    const map = text(
      await handlersFor(root).handleRepoMap({ tokenBudget: 200 })
    );
    ollamaFullyDown();
    const search = text(
      await handlersFor(root).handleCodeSearch({ query: 'nothing-here' })
    );
    for (const output of [map, search]) {
      expect(output).toContain(
        'file cap hit: kept the first 20000 of 20003 files in path order; 3 left out (fix: list generated'
      );
      expect(output).toContain('skipped: 1 over 262144 bytes');
    }
  }, 120_000);

  it('shares one refresh for one project reached by two paths (realpath key)', async () => {
    const root = await makeRepo();
    const alias = path.join(await tempDir('tls-alias-'), 'repo');
    await symlink(root, alias);
    const [a, b] = await Promise.all([
      ensureRepoMap(alias),
      ensureRepoMap(root),
    ]);
    expect(a).toBe(b);
  });

  it('ignores GIT_* variables of the calling process', async () => {
    const root = await makeRepo();
    const saved = { ...process.env };
    process.env.GIT_DIR = path.join(root, 'nope');
    process.env.GIT_INDEX_FILE = path.join(root, 'nope-index');
    try {
      const r = await handlersFor(root).handleRepoMap({});
      expect(r.isError).toBe(false);
      expect(text(r)).toContain('src/alpha.ts:');
    } finally {
      delete process.env.GIT_DIR;
      delete process.env.GIT_INDEX_FILE;
      Object.assign(process.env, saved);
    }
  });
});

describe('code_search', () => {
  it('starts one background build, answers with text matches, and a concurrent call joins it', async () => {
    const root = await makeRepo();
    let open = () => undefined as void;
    fakeOllama({ gate: new Promise<void>((resolve) => (open = resolve)) });
    const handlers = handlersFor(root);

    const [first, second] = await Promise.all([
      handlers.handleCodeSearch({ query: 'alphaWidget' }),
      handlers.handleCodeSearch({ query: 'alphaWidget' }),
    ]);
    const ticket = runningBuild(root);
    open(); // before any assertion, so a failure cannot leave the build hanging
    for (const r of [first, second]) {
      expect(r.isError).toBe(false);
      expect(text(r)).toContain(`project: ${root}`);
      expect(text(r)).toContain(
        'semantic index is being built (0 of 2 files); results below are text matches.'
      );
      expect(text(r)).toContain(
        'src/alpha.ts:1: export function alphaWidget()'
      );
    }
    expect(ticket).toBeDefined();
    expect(await ticket?.done).toEqual({
      kind: 'built',
      embedded: 2,
      skipped: 0,
    });
    expect(filePrompts).toHaveLength(2); // one build: each chunk embedded once

    const searched = text(
      await handlers.handleCodeSearch({ query: 'alphaWidget' })
    );
    expect(searched).toContain('File: src/alpha.ts (Lines 1-4)');
    expect(await readdir(path.join(root, INDEX_DIR))).not.toContain(
      'build.lock'
    );
  });

  it('respects a build another live process holds, naming its lock, and replaces a crashed one', async () => {
    const root = await makeRepo();
    fakeOllama();
    const lock = path.join(root, INDEX_DIR, 'build.lock');
    await mkdir(path.join(root, INDEX_DIR));

    const live = process.ppid;
    await writeFile(lock, JSON.stringify({ pid: live, token: 'x', at: '' }));
    const held = text(
      await handlersFor(root).handleCodeSearch({ query: 'beta' })
    );
    expect(held).toContain(
      `semantic index is being built by another process (pid ${live}, lock ${lock}); results below are text matches.`
    );
    expect(filePrompts).toHaveLength(0);
    expect(await readFile(lock, 'utf8')).toContain(`"pid":${live}`);

    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    await writeFile(lock, JSON.stringify({ pid: dead, token: 'x', at: '' }));
    const taken = text(
      await handlersFor(root).handleCodeSearch({ query: 'beta' })
    );
    expect(taken).toContain('semantic index is being built (');
    expect(await runningBuild(root)?.done).toMatchObject({ kind: 'built' });
  });

  it('takes over a leftover lock with this process pid (M8)', async () => {
    const root = await makeRepo();
    fakeOllama();
    await mkdir(path.join(root, INDEX_DIR));
    await writeFile(
      path.join(root, INDEX_DIR, 'build.lock'),
      JSON.stringify({ pid: process.pid, token: 'old', at: '' })
    );
    const r = text(await handlersFor(root).handleCodeSearch({ query: 'beta' }));
    expect(r).toContain('semantic index is being built (');
    expect(await runningBuild(root)?.done).toMatchObject({ kind: 'built' });
  });

  it('takes over a lock not refreshed for minutes even when its pid is alive (M1)', async () => {
    const root = await makeRepo();
    fakeOllama();
    const lock = path.join(root, INDEX_DIR, 'build.lock');
    await mkdir(path.join(root, INDEX_DIR));
    await writeFile(
      lock,
      JSON.stringify({ pid: process.ppid, token: 'x', at: '' })
    );
    const old = new Date(Date.now() - 10 * 60_000);
    await utimes(lock, old, old);
    const r = text(await handlersFor(root).handleCodeSearch({ query: 'beta' }));
    expect(r).toContain('semantic index is being built (');
    expect(await runningBuild(root)?.done).toMatchObject({ kind: 'built' });
  });

  it('drops its result when another process took over the lock mid-build (M8)', async () => {
    const root = await makeRepo();
    let open = () => undefined as void;
    fakeOllama({ gate: new Promise<void>((r) => (open = r)) });
    await handlersFor(root).handleCodeSearch({ query: 'x' });
    const ticket = runningBuild(root);
    try {
      await until(() => filePrompts.length > 0);
      const lock = path.join(root, INDEX_DIR, 'build.lock');
      const theirs = JSON.stringify({
        pid: process.ppid,
        token: 'theirs',
        at: '',
      });
      await writeFile(lock, theirs);
      open();
      expect(await ticket?.done).toEqual({
        kind: 'failed',
        message: expect.stringContaining('took over the build lock'),
      });
      expect(await readdir(path.join(root, INDEX_DIR))).not.toContain(
        'index.json'
      );
      expect(await readFile(lock, 'utf8')).toBe(theirs); // not released by us
    } finally {
      open();
    }
  });

  it('re-embeds a few changed files before searching', async () => {
    const root = await makeRepo();
    await buildIndex(root);
    filePrompts = [];
    await writeFile(
      path.join(root, 'src/alpha.ts'),
      "export function zebraZone() {\n  return 'zzz zebra';\n}\n"
    );
    const r = text(
      await handlersFor(root).handleCodeSearch({
        query: 'zebra zone zzz',
        k: 1,
      })
    );
    expect(filePrompts).toHaveLength(1);
    expect(r).toContain('File: src/alpha.ts');
    expect(r).toContain('zebraZone');
    expect(await indexText(root)).toContain('zebraZone');
    expect(await indexText(root)).not.toContain('alphaWidget');
  });

  it('searches the stale index and refreshes in the background when many files changed', async () => {
    const root = await makeRepo();
    await buildIndex(root);
    for (let i = 0; i < 6; i++) {
      await writeFile(
        path.join(root, `src/extra${i}.ts`),
        `export const extra${i} = () => ${i};\n`
      );
    }
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'alpha' })
    );
    expect(r).toContain(
      'semantic index is stale for 6 changed or removed file(s) (refreshing in the background)'
    );
    expect(r).toContain(
      `Fix: call code_search again in a moment, or prebuild with`
    );
    expect(r).toContain('File: src/');
    expect(await runningBuild(root)?.done).toEqual({
      kind: 'built',
      embedded: 6,
      skipped: 0,
    });
  });

  it('answers stale and goes on in the background when the inline re-embed is slow (M5)', async () => {
    const root = await makeRepo();
    await buildIndex(root);
    await writeFile(
      path.join(root, 'src/alpha.ts'),
      'export const slow = 1;\n'
    );
    let open = () => undefined as void;
    fakeOllama({ gate: new Promise<void>((r) => (open = r)) });
    try {
      const started = Date.now();
      const r = text(
        await handlersFor(root).handleCodeSearch({ query: 'beta' })
      );
      expect(Date.now() - started).toBeGreaterThanOrEqual(9_900);
      expect(r).toContain(
        'semantic index is stale for 1 changed or removed file(s) (re-embedding takes over 10 s; continuing in the background)'
      );
      expect(runningBuild(root)).toBeDefined();
    } finally {
      open();
    }
    expect(await runningBuild(root)?.done).toMatchObject({ kind: 'built' });
  }, 30_000);

  it('says plainly when Ollama is unreachable and returns text matches', async () => {
    const root = await makeRepo();
    ollamaFullyDown();
    const r = await handlersFor(root).handleCodeSearch({ query: 'betaHelper' });
    expect(r.isError).toBe(false);
    expect(text(r)).toContain(
      'Ollama is not reachable at http://localhost:11434/api/embeddings (connect ECONNREFUSED 127.0.0.1:11434)'
    );
    expect(text(r)).toContain('ollama serve');
    expect(text(r)).toContain('Results below are text matches.');
    expect(text(r)).toContain('src/beta.ts:1: export const betaHelper');
    expect(runningBuild(root)).toBeUndefined();
  });

  it('skips a file the model rejects, reports it, and retries it only when it changes (H1)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/bad.ts'),
      'export const rejectMe = 1;\n'
    );
    const rejectBad: Behaviour = (p) =>
      p.includes('rejectMe') ? 'reject' : 'ok';
    expect(await buildIndex(root, { behaviour: rejectBad })).toEqual({
      kind: 'built',
      embedded: 2,
      skipped: 1,
    });
    filePrompts = [];
    fakeOllama({ behaviour: rejectBad });
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'alpha' })
    );
    expect(filePrompts).toHaveLength(0); // not retried while unchanged
    expect(r).toContain('1 file(s) are not in the semantic index');
    expect(r).toContain('(first: src/bad.ts, Ollama at');
    expect(r).toContain('delete .tls-index/index.json to retry all files');
    await writeFile(path.join(root, 'src/bad.ts'), 'export const fixed = 2;\n');
    fakeOllama();
    await handlersFor(root).handleCodeSearch({ query: 'alpha' });
    expect(filePrompts.join('')).toContain('fixed');
    expect(await indexText(root)).not.toContain('"skipped"');
  });

  it('cuts chunk text at CHUNK_MAX_CHARS before embedding (H1)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/wide.ts'),
      `export const wide = '${'w'.repeat(10_000)}';\n`
    );
    await buildIndex(root);
    expect(filePrompts.length).toBeGreaterThan(0);
    for (const prompt of filePrompts) {
      expect(prompt.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    }
  });

  it('shows why the last build failed in the next answer (H1)', async () => {
    const root = await makeRepo();
    expect(await buildIndex(root, { behaviour: () => 'down' })).toEqual({
      kind: 'failed',
      message: expect.stringContaining('Ollama is not reachable'),
    });
    let open = () => undefined as void;
    fakeOllama({ gate: new Promise<void>((r) => (open = r)) });
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'alpha' })
    );
    open();
    expect(r).toContain(
      'semantic index is being built (0 of 2 files); last build failed: Ollama is not reachable at'
    );
    expect(r).toContain('fix: start it with `ollama serve`');
    expect(await runningBuild(root)?.done).toMatchObject({ kind: 'built' });
  });

  it('keeps a partial build and retries only the rest (M8)', async () => {
    const root = await makeRepo();
    const betaDown: Behaviour = (p) =>
      p.includes('betaHelper') ? 'down' : 'ok';
    expect(await buildIndex(root, { behaviour: betaDown })).toMatchObject({
      kind: 'failed',
    });
    expect(await indexText(root)).toContain('alphaWidget');
    filePrompts = [];
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'betaHelper', k: 1 })
    );
    expect(filePrompts).toHaveLength(1);
    expect(filePrompts[0]).toContain('betaHelper');
    expect(r).toContain('File: src/beta.ts');
  });

  it('never serves, and drops from the index, a file that became ignored (M8)', async () => {
    const root = await makeRepo();
    await buildIndex(root);
    await writeFile(
      path.join(root, '.gitignore'),
      'secret/\n.env\nlogs/\nsrc/beta.ts\n'
    );
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'betaHelper', k: 5 })
    );
    expect(r).not.toContain('betaHelper');
    expect(r).not.toContain('src/beta.ts');
    expect(await indexText(root)).not.toContain('betaHelper');
  });

  it('keeps a finished build when the lock cannot be released', async () => {
    const root = await makeRepo();
    // The module object the code imports (a namespace import is read-only).
    const fsp =
      jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
    const realRename = fsp.rename;
    const rename = jest
      .spyOn(fsp, 'rename')
      .mockImplementation(async (from, to) => {
        if (String(to).includes('.claim.')) throw new Error('EPERM simulated');
        return realRename(from, to);
      });
    const quiet = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      expect(await buildIndex(root)).toMatchObject({ kind: 'built' });
      expect(quiet).toHaveBeenCalledWith(
        expect.stringContaining('lock release failed: EPERM simulated')
      );
    } finally {
      rename.mockRestore();
      quiet.mockRestore();
    }
  });

  it('removes temp and claim files older than an hour at build start', async () => {
    const root = await makeRepo();
    const dir = path.join(root, INDEX_DIR);
    await mkdir(dir);
    const hoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    for (const name of ['index.json.1.a.tmp', 'build.lock.claim.1.b']) {
      await writeFile(path.join(dir, name), '');
      await utimes(path.join(dir, name), hoursAgo, hoursAgo);
    }
    await writeFile(path.join(dir, 'fresh.tmp'), '');
    await buildIndex(root);
    const left = await readdir(dir);
    expect(left).toContain('fresh.tmp');
    expect(left).not.toContain('index.json.1.a.tmp');
    expect(left).not.toContain('build.lock.claim.1.b');
  });

  it('rejects a missing query', async () => {
    const r = await new CodebaseHandlers().handleCodeSearch({ query: ' ' });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/^code_search failed: /);
  });
});

describe('file selection', () => {
  it('never puts git-ignored files or links out of the project in the map, the index or results', async () => {
    const root = await makeRepo();
    const outside = await tempDir('tls-outside-');
    await writeFile(
      path.join(outside, 'far.ts'),
      "export function farAway() {\n  return 'hunter2';\n}\n"
    );
    await symlink(path.join(outside, 'far.ts'), path.join(root, 'src/link.ts'));
    const handlers = handlersFor(root);

    const map = text(await handlers.handleRepoMap({}));
    await buildIndex(root);
    const index = await indexText(root);
    const semantic = text(
      await handlers.handleCodeSearch({ query: 'hunter2', k: 50 })
    );
    ollamaFullyDown();
    const plain = text(await handlers.handleCodeSearch({ query: 'hunter2' }));

    for (const output of [map, index, semantic, plain]) {
      expect(output).not.toContain('hunter2');
      expect(output).not.toContain('leakSecret');
      expect(output).not.toContain('farAway');
      expect(output).not.toMatch(/secret\/|logs\/|\.env|link\.ts/);
    }
    expect(plain).toContain('No text matches.');
    expect(map).toContain('skipped: 1 symbolic links or outside the project');
  });

  it('leaves out a tracked folder that was swapped for a link out of the project', async () => {
    const root = await makeRepo();
    await mkdir(path.join(root, 'lib'));
    await writeFile(
      path.join(root, 'lib/inner.ts'),
      'export function innerOne() {}\n'
    );
    gitIn(root, 'add', 'lib/inner.ts');
    const outside = await tempDir('tls-swap-');
    await writeFile(
      path.join(outside, 'inner.ts'),
      'export function swappedIn() {}\n'
    );
    await rm(path.join(root, 'lib'), { recursive: true });
    await symlink(outside, path.join(root, 'lib'));
    const map = text(await handlersFor(root).handleRepoMap({}));
    expect(map).not.toContain('swappedIn');
    expect(map).not.toContain('lib/inner.ts');
    expect(map).toContain('skipped: 1 symbolic links or outside the project');
  });

  it('leaves out what .tls-index-ignore lists, tracked or not, and key files (M3)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, '.tls-index-ignore'),
      'private/\n*.secret.ts\ndrafts/\n'
    );
    await mkdir(path.join(root, 'private'));
    await writeFile(
      path.join(root, 'private/plan.ts'),
      'export function privatePlan() {}\n'
    );
    await writeFile(
      path.join(root, 'src/token.secret.ts'),
      'export function tokenSecret() {}\n'
    );
    await mkdir(path.join(root, 'drafts'));
    await writeFile(
      path.join(root, 'drafts/idea.ts'),
      'export function draftIdea() {}\n'
    );
    await mkdir(path.join(root, 'keys'));
    await writeFile(
      path.join(root, 'keys/id_rsa'),
      'PRIVATE KEY privatePlan\n'
    );
    await writeFile(path.join(root, '.npmrc'), '//registry/:_authToken=abc\n');
    gitIn(
      root,
      'add',
      'private/plan.ts',
      'src/token.secret.ts',
      'keys/id_rsa',
      '.npmrc'
    );
    const handlers = handlersFor(root);

    const map = text(await handlers.handleRepoMap({}));
    await buildIndex(root);
    const index = await indexText(root);
    ollamaFullyDown();
    const plain = text(
      await handlers.handleCodeSearch({
        query: 'privatePlan tokenSecret draftIdea',
      })
    );
    for (const output of [map, index, plain]) {
      expect(output).not.toMatch(/privatePlan|tokenSecret|draftIdea/);
    }
    expect(map).toContain('src/alpha.ts:');
    for (const [file, why] of [
      ['private/plan.ts', '.tls-index-ignore lists it'],
      ['keys/id_rsa', 'files named like id_rsa* can hold keys or credentials'],
      ['.npmrc', 'files named like .npmrc can hold keys or credentials'],
    ]) {
      const r = await handlers.handleReadRegion({
        path: file,
        startLine: 1,
        endLine: 1,
      });
      expect(r.isError).toBe(true);
      expect(text(r)).toContain(why);
    }
  });

  it('covers .mjs, .cjs, .sh, .toml and .sql, also in an index built before', async () => {
    const root = await makeRepo();
    await buildIndex(root);
    const files = {
      'run.mjs': 'export function runZebra() {}\n',
      'old.cjs': 'function oldZebra() {}\n',
      'go.sh':
        '#!/usr/bin/env bash\n# One zebra\n# Two\nzebra_up() {\n  echo up\n}\nfunction zebra_down {\n  :\n}\nzebra_up\n',
      'conf.toml': '# Zebra settings\nname = "zebra"\n',
      'schema.sql':
        '-- Zebras\nCREATE TABLE IF NOT EXISTS zebra (\n  id int\n);\ncreate or replace view zebras as select 1;\n',
    };
    for (const [name, content] of Object.entries(files)) {
      await writeFile(path.join(root, name), content);
    }
    const h = handlersFor(root);
    const map = text(await h.handleRepoMap({}));
    for (const symbol of [
      'export function runZebra()',
      'function oldZebra()',
      'zebra_up()',
      'function zebra_down',
      'CREATE TABLE IF NOT EXISTS zebra',
      'create or replace view zebras',
    ]) {
      expect(map).toContain(symbol);
    }
    expect(map).not.toContain('One zebra');

    filePrompts = [];
    const found = text(await h.handleCodeSearch({ query: 'zebra', k: 20 }));
    for (const name of Object.keys(files)) expect(found).toContain(name);
    // A comment is no heading: it stays with the code below it.
    expect(filePrompts).toContain('#!/usr/bin/env bash\n# One zebra\n# Two');
  });

  it('keeps ignored and secret files of the new kinds out', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, '.gitignore'),
      'secret/\n.env\nlogs/\nlocal.sql\n'
    );
    await writeFile(path.join(root, '.tls-index-ignore'), 'dump.sql\n');
    const names = [
      'local.sql',
      'dump.sql',
      'secrets.sh',
      'Credentials.sql',
      'my-secret.toml',
      '.env.sh',
    ];
    for (const name of names) {
      await writeFile(path.join(root, name), 'zebra() {\n}\n');
    }
    // Code that only handles secrets is ordinary source.
    await writeFile(
      path.join(root, 'scan-secrets.mjs'),
      'export function zebra() {}\n'
    );
    await buildIndex(root);
    const h = handlersFor(root);
    const answers =
      text(await h.handleRepoMap({})) +
      text(await h.handleCodeSearch({ query: 'zebra', k: 20 }));
    expect(answers).toContain('scan-secrets.mjs');
    for (const name of names) expect(answers).not.toContain(name);
    for (const name of ['secrets.sh', 'Credentials.sql']) {
      const read = await h.handleReadRegion({ path: name });
      expect(read.isError).toBe(true);
    }
  });

  it('refuses a folder that is not a git repository, naming the fix', async () => {
    const root = await tempDir('tls-nogit-');
    await writeFile(path.join(root, 'a.ts'), 'export const a = 1;\n');
    fakeOllama();
    for (const r of [
      await handlersFor(root).handleRepoMap({}),
      await handlersFor(root).handleCodeSearch({ query: 'a' }),
    ]) {
      expect(r.isError).toBe(true);
      expect(text(r)).toContain(
        `${root} (from client root) is not inside a git repository`
      );
      expect(text(r)).toContain('git init');
    }
    expect(await readdir(root)).toEqual(['a.ts']);
  });
});

describe('which project (H2)', () => {
  const savedInit = process.env.INIT_CWD;
  afterEach(() => {
    if (savedInit === undefined) delete process.env.INIT_CWD;
    else process.env.INIT_CWD = savedInit;
  });
  const projectOf = async (h: CodebaseHandlers) =>
    text(await h.handleRepoMap({})).split('\n')[0];

  it('takes the MCP client root over INIT_CWD and a stray ancestor package.json', async () => {
    const repo = await makeRepo();
    const stray = await makeRepo();
    process.env.INIT_CWD = stray;
    const h = new CodebaseHandlers(
      async () => [repo],
      async () => stray
    );
    expect(await projectOf(h)).toBe(`project: ${repo} (from client root)`);
  });

  it('takes INIT_CWD when there is no client root, before the ancestor project', async () => {
    const repo = await makeRepo();
    const stray = await makeRepo();
    process.env.INIT_CWD = repo;
    const h = new CodebaseHandlers(
      async () => [],
      async () => stray
    );
    expect(await projectOf(h)).toBe(`project: ${repo} (from INIT_CWD)`);
  });

  it('takes the ancestor project when there is no client root and no INIT_CWD', async () => {
    const repo = await makeRepo();
    delete process.env.INIT_CWD;
    const h = new CodebaseHandlers(
      async () => [],
      async () => repo
    );
    expect(await projectOf(h)).toBe(`project: ${repo} (from walk-up)`);
  });

  /** A repo with apps/web holding its own source, next to the repo's src/. */
  async function makeMonorepo() {
    const repo = await makeRepo();
    const web = path.join(repo, 'apps/web');
    await mkdir(path.join(web, 'drafts'), { recursive: true });
    await writeFile(
      path.join(web, 'page.ts'),
      'export function webPage() {}\n'
    );
    await writeFile(
      path.join(web, 'drafts/idea.ts'),
      'export function webDraft() {}\n'
    );
    return { repo, web };
  }

  it('keeps an explicit sub-folder as the project: lists, indexes and writes only there (F1)', async () => {
    const { repo, web } = await makeMonorepo();
    const map = text(await handlersFor(web).handleRepoMap({}));
    expect(map.split('\n')[0]).toBe(`project: ${web} (from client root)`);
    expect(map).toContain('page.ts:\n  export function webPage()');
    expect(map).not.toContain('alphaWidget');
    await buildIndex(web);
    expect(await indexText(web)).toContain('webPage');
    expect(await indexText(web)).not.toContain('alphaWidget');
    await expect(readdir(path.join(repo, INDEX_DIR))).rejects.toThrow(/ENOENT/);
    expect(gitIn(repo, 'ls-files', '-o', '--exclude-standard')).not.toContain(
      INDEX_DIR
    );
  });

  it('widens a guessed folder (walk-up) to its git top-level (F1)', async () => {
    const { repo, web } = await makeMonorepo();
    delete process.env.INIT_CWD;
    const r = text(
      await new CodebaseHandlers(
        async () => [],
        async () => web
      ).handleRepoMap({})
    );
    expect(r.split('\n')[0]).toBe(`project: ${repo} (from walk-up)`);
    expect(r).toContain('src/alpha.ts:');
    expect(r).toContain('apps/web/page.ts:');
  });

  it('reads paths and .tls-index-ignore relative to an explicit sub-folder (F3)', async () => {
    const { repo, web } = await makeMonorepo();
    // Anchored (`/drafts/`) and unanchored (`web`, the project folder's own
    // name) patterns: both relative to apps/web, never the repository.
    await writeFile(path.join(web, '.tls-index-ignore'), '/drafts/\nweb\n');
    await mkdir(path.join(repo, 'drafts'));
    await writeFile(
      path.join(repo, 'drafts/top.ts'),
      'export function topDraft() {}\n'
    );
    gitIn(repo, 'add', 'apps/web/drafts/idea.ts'); // tracked files too
    const h = handlersFor(web);
    const read = await h.handleReadRegion({
      path: 'page.ts',
      startLine: 1,
      endLine: 1,
    });
    expect(text(read)).toBe(
      `project: ${web} (from client root)\nFile: page.ts (Lines 1-1)\n\nexport function webPage() {}`
    );
    const draft = await h.handleReadRegion({
      path: 'drafts/idea.ts',
      startLine: 1,
      endLine: 1,
    });
    expect(draft.isError).toBe(true);
    expect(text(draft)).toContain('.tls-index-ignore lists it');
    const map = text(await h.handleRepoMap({}));
    expect(map).not.toContain('webDraft');
    expect(map).toContain('page.ts:');
    expect(text(await handlersFor(repo).handleRepoMap({}))).toContain(
      'topDraft'
    );
  });

  it('refuses a non-git folder inside a stray repository at HOME, loudly (F1)', async () => {
    const home = await tempDir('tls-home-');
    gitIn(home, 'init', '-q');
    const child = path.join(home, 'work');
    await mkdir(child);
    await writeFile(path.join(child, 'a.ts'), 'export const a = 1;\n');
    // jest's process.env is a copy the native os.homedir() never sees.
    const homedir = jest.spyOn(os, 'homedir').mockReturnValue(home);
    try {
      fakeOllama();
      for (const r of [
        await handlersFor(child).handleRepoMap({}),
        await handlersFor(child).handleCodeSearch({ query: 'a' }),
        await handlersFor(child).handleReadRegion({
          path: 'a.ts',
          startLine: 1,
          endLine: 1,
        }),
        await handlersFor(home).handleRepoMap({}),
      ]) {
        expect(text(r)).toContain(`which is your home folder`);
        expect(r.isError).toBe(true);
        expect(text(r)).toContain('Fix: ');
      }
      expect(await readdir(child)).toEqual(['a.ts']);
      expect((await readdir(home)).sort()).toEqual(['.git', 'work']);
      // apply_patch needs no git: it patches inside the folder itself.
      const patch = '<<<<<<< SEARCH\n=======\nnew\n>>>>>>> REPLACE';
      const ok = await handlersFor(child).handleApplyPatch({
        path: 'b.ts',
        patch,
      });
      expect(text(ok)).toBe(
        `project: ${child} (from client root)\nSuccessfully applied patch to b.ts`
      );
      const atHome = await handlersFor(home).handleApplyPatch({
        path: 'b.ts',
        patch,
      });
      expect(atHome.isError).toBe(true);
      expect(text(atHome)).toContain('your home folder');
    } finally {
      homedir.mockRestore();
    }
  });

  it('names the source of a non-git explicit folder (F7)', async () => {
    const plain = await tempDir('tls-plain-');
    process.env.INIT_CWD = plain;
    const r = await new CodebaseHandlers(async () => []).handleRepoMap({});
    expect(r.isError).toBe(true);
    expect(text(r)).toContain(
      `${plain} (from INIT_CWD) is not inside a git repository`
    );
  });

  it('says which client root is used when there are several (F7)', async () => {
    const repo = await makeRepo();
    const other = await makeRepo();
    const h = new CodebaseHandlers(async () => [repo, other]);
    const r = text(await h.handleRepoMap({}));
    expect(r.split('\n').slice(0, 2)).toEqual([
      `project: ${repo} (from client root)`,
      `the client sent 2 roots; only the first is used, not: ${other}`,
    ]);
  });

  it('keeps a trailing space in a git top-level folder name (F11)', async () => {
    const parent = await tempDir('tls-space-');
    const repo = path.join(parent, 'repo ');
    await mkdir(path.join(repo, 'src'), { recursive: true });
    gitIn(repo, 'init', '-q');
    await writeFile(
      path.join(repo, 'src/a.ts'),
      'export function spaced() {}\n'
    );
    delete process.env.INIT_CWD;
    const h = new CodebaseHandlers(
      async () => [],
      async () => path.join(repo, 'src')
    );
    const r = text(await h.handleRepoMap({}));
    expect(r.split('\n')[0]).toBe(`project: ${repo} (from walk-up)`);
    expect(r).toContain('src/a.ts:');
  });
});

describe('read_region and apply_patch paths (M2)', () => {
  it('does not hand out a skill source or the pack, except inside a toolbox repo', async () => {
    const root = await makeRepo();
    const skill = '---\n# tls-guard: STOP.\nname: ask\n---\nSKILL TEXT\n';
    await mkdir(path.join(root, 'vendor/toolbox/.ai/skills'), {
      recursive: true,
    });
    await writeFile(path.join(root, 'vendor/toolbox/.ai/skills/ask.md'), skill);
    await writeFile(path.join(root, 'vendor/skills.pack'), 'SKILL TEXT\n');
    const install = path.join(root, 'vendor/toolbox');
    const handlers = new CodebaseHandlers(
      async () => [root],
      undefined,
      () => install
    );
    const read = (file: string, h = handlers) =>
      h.handleReadRegion({ path: file, startLine: 1, endLine: 9 });
    for (const file of [
      'vendor/toolbox/.ai/skills/ask.md',
      'vendor/skills.pack',
    ]) {
      const r = await read(file);
      if (text(r).includes('SKILL TEXT'))
        throw new Error('read_region returned skill text');
      expect(text(r)).toMatch(/^read_region: refused .*get_skills/);
    }
    // A copy anywhere is known by its guard line, whatever the install is.
    expect(
      (await read('vendor/toolbox/.ai/skills/ask.md', handlersFor(root)))
        .isError
    ).toBe(true);
    await writeFile(
      path.join(root, 'package.json'),
      '{"name":"tech-lead-stack-workspace"}'
    );
    for (const folder of ['.ai/skills', '.agents/workflows'])
      await mkdir(path.join(root, folder), { recursive: true });
    expect(text(await read('vendor/toolbox/.ai/skills/ask.md'))).toContain(
      'SKILL TEXT'
    );
  });

  it('reads a project file and names the project', async () => {
    const root = await makeRepo();
    const r = await handlersFor(root).handleReadRegion({
      path: 'src/alpha.ts',
      startLine: 1,
      endLine: 1,
    });
    expect(r.isError).toBe(false);
    expect(text(r)).toBe(
      `project: ${root} (from client root)\nFile: src/alpha.ts (Lines 1-1)\n\nexport function alphaWidget() {`
    );
  });

  it('refuses reads outside the project, through links, of .git and .env, and of ignored files', async () => {
    const root = await makeRepo();
    const outside = await tempDir('tls-read-');
    await writeFile(path.join(outside, 'far.ts'), 'far away\n');
    await symlink(path.join(outside, 'far.ts'), path.join(root, 'src/out.ts'));
    const handlers = handlersFor(root);
    for (const [file, why] of [
      [path.join(outside, 'far.ts'), 'outside the project'],
      ['../../etc/hosts', 'outside the project'],
      ['src/out.ts', 'outside the project'],
      ['.env', 'environment files (.env*) can hold secrets'],
      ['.git/config', 'git internals (.git)'],
      ['secret/key.ts', 'git ignores it'],
    ]) {
      const r = await handlers.handleReadRegion({
        path: file,
        startLine: 1,
        endLine: 1,
      });
      expect(r.isError).toBe(true);
      expect(text(r)).toMatch(/^read_region: refused /);
      expect(text(r)).toContain(why);
      expect(text(r)).not.toMatch(/hunter2|far away/);
    }
  });

  it.each([
    ['startLine', { startLine: '1' }],
    ['startLine', { startLine: 0 }],
    ['endLine', { startLine: 2, endLine: 1 }],
    ['endLine', { endLine: 1.5 }],
    ['path', { path: undefined }],
  ])('read_region names a bad %s: %j', async (field, bad) => {
    const root = await makeRepo();
    const good = { path: 'src/alpha.ts', startLine: 1, endLine: 1 };
    const r = await handlersFor(root).handleReadRegion({ ...good, ...bad });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/^read_region failed: /);
    expect(text(r)).toContain(`→ at ${field}`);
  });

  it('refuses patches outside the project, to .git, .env, .tls-index and through links', async () => {
    const root = await makeRepo();
    await symlink(
      path.join(root, 'src/alpha.ts'),
      path.join(root, 'src/alias.ts')
    );
    const patch = '<<<<<<< SEARCH\n=======\nchanged\n>>>>>>> REPLACE';
    const handlers = handlersFor(root);
    for (const [file, why] of [
      ['../escape.ts', 'outside the project'],
      ['.env', 'environment files'],
      ['.git/config', 'git internals'],
      [`${INDEX_DIR}/index.json`, 'managed by the tools'],
      ['src/alias.ts', 'symbolic link'],
    ]) {
      const r = await handlers.handleApplyPatch({ path: file, patch });
      expect(r.isError).toBe(true);
      expect(text(r)).toMatch(/^apply_patch: refused /);
      expect(text(r)).toContain(why);
    }
    expect(await readFile(path.join(root, '.env'), 'utf8')).toBe(
      'TOKEN=hunter2\n'
    );
    expect(await readFile(path.join(root, 'src/alpha.ts'), 'utf8')).toContain(
      'alphaWidget'
    );
    await expect(
      readFile(path.join(path.dirname(root), 'escape.ts'))
    ).rejects.toThrow();

    const ok = await handlers.handleApplyPatch({ path: 'src/new.ts', patch });
    expect(text(ok)).toBe(
      `project: ${root} (from client root)\nSuccessfully applied patch to src/new.ts`
    );
    expect(await readFile(path.join(root, 'src/new.ts'), 'utf8')).toBe(
      'changed\n'
    );
  });
});

describe('embedding failures during a build (F2)', () => {
  const noSkips = async (root: string) =>
    expect(await indexText(root).catch(() => '')).not.toContain('"skipped"');

  it.each([
    [401, 'nothing in between asks for a login'],
    [403, 'nothing in between asks for a login'],
    [404, 'ollama pull'],
  ])(
    'stops on HTTP %i without a probe, names the fix and records no skip',
    async (status, fix) => {
      const root = await makeRepo();
      const outcome = await buildIndex(root, { behaviour: () => status });
      expect(outcome).toEqual({
        kind: 'failed',
        message: expect.stringContaining(`answered ${status}`),
      });
      expect((outcome as { message: string }).message).toContain(fix);
      expect(filePrompts).toHaveLength(1); // stopped at the first file
      expect(
        fetchMock.mock.calls.map(([, init]) => String(init?.body))
      ).not.toContainEqual(expect.stringContaining('"prompt":"ok"')); // no probe
      await noSkips(root);
    }
  );

  it.each([429, 500, 502, 503, 504])(
    'stops on HTTP %i when the probe fails too, records no skip and does not say pull (N2)',
    async (status) => {
      const root = await makeRepo();
      const outcome = await buildIndex(root, {
        behaviour: () => status,
        queries: (p) => (p === 'ok' ? status : 'ok'), // the probe text is 'ok'
      });
      expect(outcome).toEqual({
        kind: 'failed',
        message: expect.stringContaining('then a tiny probe failed too'),
      });
      const message = (outcome as { message: string }).message;
      expect(message).toContain('no file was marked skipped');
      expect(message).toContain('ollama ps');
      expect(message).not.toContain('ollama pull');
      expect(filePrompts).toHaveLength(1);
      await noSkips(root);
    }
  );

  it('skips a file that gets a 500 while the probe still embeds, and goes on (N2)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/bad.ts'),
      'export const chokeOnMe = 1;\n'
    );
    const outcome = await buildIndex(root, {
      behaviour: (p) => (p.includes('chokeOnMe') ? 500 : 'ok'),
    });
    expect(outcome).toEqual({ kind: 'built', embedded: 2, skipped: 1 });
    expect(filePrompts.filter((p) => p.includes('chokeOnMe'))).toHaveLength(2); // retried once
    const index = JSON.parse(await indexText(root));
    expect(index.files['src/bad.ts']).toMatchObject({
      skipped: expect.stringContaining('answered 500'),
      skippedAt: expect.any(Number),
      skipKind: 'server-error',
    });
  });

  it('retries a chunk once after a short delay when a 500 passes the probe (r4)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/bad.ts'),
      'export const chokeOnce = 1;\n'
    );
    let failed = false;
    const started = Date.now();
    const outcome = await buildIndex(root, {
      behaviour: (p) => {
        if (!p.includes('chokeOnce') || failed) return 'ok';
        failed = true;
        return 503;
      },
    });
    expect(outcome).toEqual({ kind: 'built', embedded: 3, skipped: 0 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(
      SERVER_ERROR_RETRY_DELAY_MS - 50
    );
    expect(await indexText(root)).toContain('chokeOnce');
  }, 15_000); // waits the real SERVER_ERROR_RETRY_DELAY_MS

  it('retries server-error skips after 5 min and rejections only after 1 h (r4)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/bad1.ts'),
      'export const chokeOnMe = 1;\n'
    );
    await writeFile(
      path.join(root, 'src/bad2.ts'),
      'export const rejectMe = 1;\n'
    );
    const failing: Behaviour = (p) =>
      p.includes('chokeOnMe') ? 500 : p.includes('rejectMe') ? 'reject' : 'ok';
    expect(await buildIndex(root, { behaviour: failing })).toEqual({
      kind: 'built',
      embedded: 2,
      skipped: 2,
    });
    const file = path.join(root, INDEX_DIR, 'index.json');
    const index = JSON.parse(await readFile(file, 'utf8'));
    expect(index.files['src/bad2.ts'].skipKind).toBe('rejected');
    for (const rel of ['src/bad1.ts', 'src/bad2.ts']) {
      index.files[rel].skippedAt = Date.now() - SERVER_SKIP_RETRY_MS - 60_000;
    }
    await writeFile(file, JSON.stringify(index));
    filePrompts = [];
    fakeOllama();
    await handlersFor(root).handleCodeSearch({ query: 'alpha' });
    expect(filePrompts.join('')).toContain('chokeOnMe');
    expect(filePrompts.join('')).not.toContain('rejectMe');
    expect(SKIP_RETRY_MS).toBeGreaterThan(SERVER_SKIP_RETRY_MS + 60_000);
  }, 15_000); // waits the real SERVER_ERROR_RETRY_DELAY_MS

  it('stops and records no skip when a tiny probe fails after a rejection', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/bad.ts'),
      'export const rejectMe = 1;\n'
    );
    const outcome = await buildIndex(root, {
      behaviour: (p) => (p.includes('rejectMe') ? 'reject' : 'ok'),
      queries: (p) => (p === 'ok' ? 500 : 'ok'), // the probe text is 'ok'
    });
    expect(outcome).toEqual({
      kind: 'failed',
      message: expect.stringContaining('then a tiny probe failed too'),
    });
    expect((outcome as { message: string }).message).toContain(
      'no file was marked skipped'
    );
    await noSkips(root);
  });

  it('keeps going after several rejections in a row while the probe works (N3)', async () => {
    const root = await makeRepo();
    for (const n of [1, 2, 3, 4]) {
      await writeFile(
        path.join(root, `src/bad${n}.ts`),
        `export const rejectMe${n} = 1;\n`
      );
    }
    const outcome = await buildIndex(root, {
      behaviour: (p) => (p.includes('rejectMe') ? 'reject' : 'ok'),
    });
    expect(outcome).toEqual({ kind: 'built', embedded: 2, skipped: 4 });
    expect(filePrompts.join('')).toContain('betaHelper'); // went on after the four
    const index = JSON.parse(await indexText(root));
    expect(
      Object.keys(index.files).filter((f) => index.files[f].skipped)
    ).toEqual(['src/bad1.ts', 'src/bad2.ts', 'src/bad3.ts', 'src/bad4.ts']);
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'alpha' })
    );
    expect(r).toContain('4 file(s) are not in the semantic index');
    expect(r).toContain('(first: src/bad1.ts, Ollama at');
    expect(r).toContain('delete .tls-index/index.json to retry all files');
  });

  it('retries a skipped file after the retry window even when unchanged', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/bad.ts'),
      'export const rejectMe = 1;\n'
    );
    await buildIndex(root, {
      behaviour: (p) => (p.includes('rejectMe') ? 'reject' : 'ok'),
    });
    const file = path.join(root, INDEX_DIR, 'index.json');
    const index = JSON.parse(await readFile(file, 'utf8'));
    expect(index.files['src/bad.ts'].skippedAt).toEqual(expect.any(Number));
    index.files['src/bad.ts'].skippedAt = Date.now() - 2 * 60 * 60_000;
    await writeFile(file, JSON.stringify(index));
    filePrompts = [];
    fakeOllama(); // the model takes it now
    const r = text(
      await handlersFor(root).handleCodeSearch({ query: 'rejectMe', k: 5 })
    );
    expect(filePrompts.join('')).toContain('rejectMe');
    expect(r).toContain('File: src/bad.ts');
    expect(await indexText(root)).not.toContain('"skipped"');
  });
});

describe('read_region and apply_patch refusals (F5, F6, F8, F9)', () => {
  const read = (root: string, file: string) =>
    handlersFor(root).handleReadRegion({
      path: file,
      startLine: 1,
      endLine: 1,
    });
  const patch = '<<<<<<< SEARCH\n=======\nchanged\n>>>>>>> REPLACE';

  it('refuses .git, .env* and key names in any case (F5)', async () => {
    const root = await makeRepo();
    await writeFile(path.join(root, 'KEY.PEM'), 'PRIVATE\n');
    await writeFile(path.join(root, 'Prod.Key'), 'PRIVATE\n');
    gitIn(root, 'add', 'KEY.PEM', 'Prod.Key');
    for (const [file, why] of [
      ['.GIT/config', 'git internals'],
      ['.Env', 'environment files'],
      ['KEY.PEM', 'files named like *.pem'],
      ['Prod.Key', 'files named like *.key'],
    ]) {
      const r = await read(root, file);
      expect(r.isError).toBe(true);
      expect(text(r)).toContain(why);
      expect(text(r)).not.toMatch(/PRIVATE|hunter2/);
    }
    for (const [file, why] of [
      ['.GIT/config', 'git internals'],
      ['.ENV', 'environment files'],
      [`${INDEX_DIR.toUpperCase()}/x.json`, 'managed by the tools'],
    ]) {
      const r = await handlersFor(root).handleApplyPatch({ path: file, patch });
      expect(r.isError).toBe(true);
      expect(text(r)).toContain(why);
    }
    expect(await readFile(path.join(root, '.env'), 'utf8')).toBe(
      'TOKEN=hunter2\n'
    );
  });

  it('reads env templates, refuses other env files and still refuses ignored ones (F6)', async () => {
    const root = await makeRepo();
    await mkdir(path.join(root, 'config'));
    for (const name of [
      '.env.example',
      '.env.sample',
      'config/.env.template',
      'config/.ENV.Example',
    ]) {
      await writeFile(path.join(root, name), 'TOKEN=\n');
      const r = await read(root, name);
      expect(r.isError).toBe(false);
      expect(text(r)).toContain('TOKEN=');
    }
    await writeFile(path.join(root, '.env.local'), 'TOKEN=hunter2\n');
    expect(text(await read(root, '.env.local'))).toContain('environment files');
    await writeFile(
      path.join(root, '.gitignore'),
      'secret/\n.env\nlogs/\n.env.example\n'
    );
    expect(text(await read(root, '.env.example'))).toContain('git ignores it');
    // apply_patch still never writes any .env* file.
    const w = await handlersFor(root).handleApplyPatch({
      path: '.env.sample',
      patch,
    });
    expect(text(w)).toContain('environment files');
  });

  it('refuses secret, credential and service-account config files but keeps such source files (F8)', async () => {
    const root = await makeRepo();
    await mkdir(path.join(root, 'config'));
    const files = {
      'config/secrets.json': '{"k":"hunter2"}\n',
      'config/service-account.json': '{"k":"hunter2"}\n',
      'config/Credentials.yml': 'k: hunter2\n',
      'src/secret-manager.ts': 'export function secretManager() {}\n',
      'src/credentialStore.ts': 'export function credentialStore() {}\n',
    };
    for (const [file, body] of Object.entries(files)) {
      await writeFile(path.join(root, file), body);
    }
    for (const [file, why] of [
      ['config/secrets.json', 'named like *secret*'],
      ['config/service-account.json', 'named like service-account*'],
      ['config/Credentials.yml', 'named like *credential*'],
    ]) {
      const r = await read(root, file);
      expect(r.isError).toBe(true);
      expect(text(r)).toContain(why);
      expect(text(r)).not.toContain('hunter2');
    }
    const map = text(await handlersFor(root).handleRepoMap({}));
    expect(map).toContain('export function secretManager()');
    expect(map).toContain('export function credentialStore()');
  });

  it('refuses a .tls-index-ignore that is a link or a folder, loudly (F8)', async () => {
    const linked = await makeRepo();
    const elsewhere = await tempDir('tls-ignore-');
    await writeFile(path.join(elsewhere, 'list'), 'src/\n');
    await symlink(
      path.join(elsewhere, 'list'),
      path.join(linked, '.tls-index-ignore')
    );
    const fromLink = await handlersFor(linked).handleRepoMap({});
    expect(fromLink.isError).toBe(true);
    expect(text(fromLink)).toContain('.tls-index-ignore is a symbolic link');
    expect(text(fromLink)).toContain('Fix: replace it with a regular file.');

    const folder = await makeRepo();
    await mkdir(path.join(folder, '.tls-index-ignore'));
    const fromFolder = await handlersFor(folder).handleReadRegion({
      path: 'src/alpha.ts',
      startLine: 1,
      endLine: 1,
    });
    expect(fromFolder.isError).toBe(true);
    expect(text(fromFolder)).toContain(
      '.tls-index-ignore is not a regular file'
    );
  });

  it('patches into a missing folder, refuses a path through a file or a dangling link (F9)', async () => {
    const root = await makeRepo();
    const h = handlersFor(root);
    const deep = await h.handleApplyPatch({
      path: 'src/new/deep/file.ts',
      patch,
    });
    expect(deep.isError).toBe(false);
    expect(
      await readFile(path.join(root, 'src/new/deep/file.ts'), 'utf8')
    ).toBe('changed\n');

    const through = await h.handleApplyPatch({
      path: 'src/alpha.ts/inner.ts',
      patch,
    });
    expect(through.isError).toBe(true);
    expect(text(through)).toContain(
      'a part of the path is a file, not a folder'
    );

    const target = path.join(await tempDir('tls-gone-'), 'missing');
    await symlink(target, path.join(root, 'gone'));
    const dangling = await h.handleApplyPatch({ path: 'gone/x.ts', patch });
    expect(dangling.isError).toBe(true);
    expect(text(dangling)).toContain(
      'gone is a symbolic link to a missing target'
    );
    await expect(readdir(target)).rejects.toThrow(/ENOENT/);
  });

  it('reads hooks from the chosen folder and warns about one it cannot parse (F4)', async () => {
    const root = await makeRepo();
    const web = path.join(root, 'apps/web');
    const hooks = path.join(web, '.ai/hooks');
    await mkdir(hooks, { recursive: true });
    await writeFile(path.join(hooks, 'a-broken.json'), '{not json');
    await writeFile(
      path.join(hooks, 'b-guard.json'),
      JSON.stringify({
        id: 'infra-guard',
        condition: { diffContains: ['infra/**'] },
        action: 'require-human-approve',
        message: 'infra needs a human',
      })
    );
    const h = handlersFor(web);
    const refused = await h.handleApplyPatch({ path: 'infra/main.tf', patch });
    const payload = JSON.parse(text(refused));
    expect(payload).toMatchObject({
      refused: true,
      guardId: 'infra-guard',
      project: web,
    });
    expect(payload.warnings).toEqual([
      expect.stringContaining('a-broken.json was not applied'),
    ]);

    const ok = text(await h.handleApplyPatch({ path: 'src/ok.ts', patch }));
    expect(ok).toContain(
      `warning: hooks file ${path.join(hooks, 'a-broken.json')} was not applied`
    );
    expect(ok).toContain('Successfully applied patch to src/ok.ts');
  });
});

describe('r3: opt-out only removes, git failures, repository guards, sources (N1-N7)', () => {
  const patch = '<<<<<<< SEARCH\n=======\nchanged\n>>>>>>> REPLACE';

  it('never brings a git-ignored file back with a ! line in .tls-index-ignore (N1)', async () => {
    const root = await makeRepo();
    await writeFile(
      path.join(root, 'src/one.draft.ts'),
      'export function oneDraft() {}\n'
    );
    await writeFile(
      path.join(root, 'src/keep.draft.ts'),
      'export function keepDraft() {}\n'
    );
    await writeFile(
      path.join(root, '.tls-index-ignore'),
      [
        '!secret/key.ts',
        '!/secret/',
        '!secret/',
        '!*.ts',
        '!.env',
        '!logs/run.json',
        '*.draft.ts',
        '!keep.draft.ts',
      ].join('\n')
    );
    const h = handlersFor(root);
    const map = text(await h.handleRepoMap({}));
    ollamaFullyDown();
    const plain = text(
      await h.handleCodeSearch({
        query: 'leakSecret hunter2 oneDraft keepDraft',
      })
    );
    for (const output of [map, plain]) {
      expect(output).not.toMatch(/leakSecret|hunter2|secret\/key\.ts|oneDraft/);
    }
    expect(map).toContain('export function keepDraft()'); // ! still re-includes its own opt-outs
    for (const file of ['secret/key.ts', 'logs/run.json']) {
      const r = await h.handleReadRegion({
        path: file,
        startLine: 1,
        endLine: 1,
      });
      expect(r.isError).toBe(true);
      expect(text(r)).toContain('git ignores it');
    }
  });

  it('patches in the folder itself, naming the git error, when git cannot run (N4)', async () => {
    const root = await makeRepo();
    const savedPath = process.env.PATH;
    process.env.PATH = path.join(root, 'no-git-here'); // git is not found
    try {
      const r = await handlersFor(root).handleApplyPatch({
        path: 'src/new.ts',
        patch,
      });
      expect(r.isError).toBe(false);
      expect(text(r)).toBe(
        [
          `project: ${root} (from client root)`,
          'git could not be used, so the folder itself is the project: git is not installed or not on PATH. The code tools list files with git so they never read ignored files; install git and try again.',
          'Successfully applied patch to src/new.ts',
        ].join('\n')
      );
      const map = await handlersFor(root).handleRepoMap({});
      expect(map.isError).toBe(true);
      expect(text(map)).toContain('git is not installed or not on PATH');
    } finally {
      process.env.PATH = savedPath;
    }
    expect(await readFile(path.join(root, 'src/new.ts'), 'utf8')).toBe(
      'changed\n'
    );
  });

  it('finds the repository guards by walking up when git cannot run, and notes it in payloads (r4)', async () => {
    const root = await makeRepo();
    const web = path.join(root, 'apps/web');
    await mkdir(path.join(web, 'src'), { recursive: true });
    await writeFile(path.join(web, 'src/x.ts'), 'old\n');
    await mkdir(path.join(root, '.ai/hooks'), { recursive: true });
    await writeFile(
      path.join(root, '.ai/hooks/top.json'),
      JSON.stringify({
        id: 'top-guard',
        condition: { diffContains: ['apps/web/infra/**'] },
        action: 'block',
        message: 'web infra is guarded at the top',
      })
    );
    const savedPath = process.env.PATH;
    process.env.PATH = path.join(root, 'no-git-here');
    try {
      const h = handlersFor(web);
      const refused = JSON.parse(
        text(await h.handleApplyPatch({ path: 'infra/main.tf', patch }))
      );
      expect(refused).toMatchObject({
        refused: true,
        guardId: 'top-guard',
        project: web,
      });
      expect(refused.note).toContain('git could not be used');
      const mismatch =
        '<<<<<<< SEARCH\nnot there\n=======\nnew\n>>>>>>> REPLACE';
      const failed = await h.handleApplyPatch({
        path: 'src/x.ts',
        patch: mismatch,
      });
      expect(failed.isError).toBe(true);
      expect(JSON.parse(text(failed))).toMatchObject({
        error: 'PatchFailed',
        note: expect.stringContaining('git could not be used'),
      });
    } finally {
      process.env.PATH = savedPath;
    }
  });

  it('stops the walk for guards at the home folder (r4)', async () => {
    const home = await tempDir('tls-home-');
    gitIn(home, 'init', '-q');
    await mkdir(path.join(home, '.ai/hooks'), { recursive: true });
    await writeFile(
      path.join(home, '.ai/hooks/all.json'),
      JSON.stringify({
        id: 'home-guard',
        condition: { diffContains: ['**'] },
        action: 'block',
        message: 'no',
      })
    );
    const child = path.join(home, 'work');
    await mkdir(child);
    const homedir = jest.spyOn(os, 'homedir').mockReturnValue(home);
    const savedPath = process.env.PATH;
    process.env.PATH = path.join(child, 'no-git-here');
    try {
      const r = await handlersFor(child).handleApplyPatch({
        path: 'a.ts',
        patch,
      });
      expect(text(r)).toContain('Successfully applied patch to a.ts');
      expect(text(r)).not.toContain('home-guard');
    } finally {
      process.env.PATH = savedPath;
      homedir.mockRestore();
    }
  });

  it('applies the repository guards too, relative to the top-level, for a sub-folder project (N5)', async () => {
    const root = await makeRepo();
    const web = path.join(root, 'apps/web');
    await mkdir(web, { recursive: true });
    await mkdir(path.join(root, '.ai/hooks'), { recursive: true });
    await writeFile(
      path.join(root, '.ai/hooks/top.json'),
      JSON.stringify({
        id: 'top-guard',
        condition: { diffContains: ['apps/web/infra/**'] },
        action: 'block',
        message: 'web infra is guarded at the top',
      })
    );
    const h = handlersFor(web);
    const refused = JSON.parse(
      text(await h.handleApplyPatch({ path: 'infra/main.tf', patch }))
    );
    expect(refused).toMatchObject({
      refused: true,
      guardId: 'top-guard',
      project: web,
    });
    const ok = await h.handleApplyPatch({ path: 'src/free.ts', patch });
    expect(text(ok)).toContain('Successfully applied patch to src/free.ts');
  });

  it('scopes .tls-index-ignore patterns under a prefix and escapes glob characters in it (N6)', () => {
    const lines = [
      '/x',
      'x',
      'a/b',
      'build/',
      '**/gen',
      'foo/**',
      '# comment',
      '',
      '   ',
      '\\#hash',
      '\\!bang',
      '!keep.ts',
      'trail  ',
      'esc\\ ',
    ];
    expect(scopePatterns(lines, '')).toEqual([
      '/x',
      '/**/x',
      '/a/b',
      '/**/build/',
      '/**/gen',
      '/foo/**',
      '/**/\\#hash',
      '/**/\\!bang',
      '!/**/keep.ts',
      '/**/trail',
      '/**/esc\\ ',
    ]);
    expect(scopePatterns(['/x', 'x', 'build/'], 'apps/web/')).toEqual([
      '/apps/web/x',
      '/apps/web/**/x',
      '/apps/web/**/build/',
    ]);
    expect(scopePatterns(['x'], 'a*b/q?r/[x]/back\\slash/')).toEqual([
      '/a\\*b/q\\?r/\\[x]/back\\\\slash/**/x',
    ]);
  });

  it('applies an anchored opt-out in a sub-folder whose name has glob characters (N6)', async () => {
    const root = await makeRepo();
    for (const folder of ['apps/w[e]b', 'apps/web']) {
      await mkdir(path.join(root, folder, 'drafts'), { recursive: true });
      await writeFile(
        path.join(root, folder, 'drafts/idea.ts'),
        'export function draftIdea() {}\n'
      );
    }
    const odd = path.join(root, 'apps/w[e]b');
    await writeFile(path.join(odd, '.tls-index-ignore'), '/drafts/\n');
    const map = text(await handlersFor(odd).handleRepoMap({}));
    expect(map.split('\n')[0]).toBe(`project: ${odd} (from client root)`);
    expect(map).not.toContain('draftIdea');
  });

  it('works in a git worktree, whose .git is a file (N6)', async () => {
    const repo = await makeRepo();
    const wt = path.join(await tempDir('tls-wt-'), 'wt');
    gitIn(repo, 'worktree', 'add', '--quiet', '--orphan', '-b', 'wt', wt);
    await writeFile(
      path.join(wt, 'tree.ts'),
      'export function treeOnly() {}\n'
    );
    const h = handlersFor(wt);
    const map = text(await h.handleRepoMap({}));
    expect(map.split('\n')[0]).toBe(`project: ${wt} (from client root)`);
    expect(map).toContain('tree.ts:\n  export function treeOnly()');
    expect(map).not.toContain('alphaWidget');
    const dotGit = await h.handleReadRegion({
      path: '.git',
      startLine: 1,
      endLine: 1,
    });
    expect(dotGit.isError).toBe(true);
    expect(text(dotGit)).toContain('git internals');
    expect(gitIn(wt, 'ls-files', '-o', '--exclude-standard')).not.toContain(
      INDEX_DIR
    );
  });

  it('follows the client roots as they change between calls (N6)', async () => {
    const a = await makeRepo();
    const b = await makeRepo();
    const answers = [[a], [b], [a]];
    const h = new CodebaseHandlers(async () => answers.shift() ?? []);
    const first = async () => text(await h.handleRepoMap({})).split('\n')[0];
    expect(await first()).toBe(`project: ${a} (from client root)`);
    expect(await first()).toBe(`project: ${b} (from client root)`);
    expect(await first()).toBe(`project: ${a} (from client root)`);
  });

  it('names a folder argument as the source (N7)', async () => {
    const repo = await makeRepo();
    const other = await makeRepo();
    const project = await resolveProject({
      argument: repo,
      clientRoots: async () => [other],
      ancestorProject: async () => other,
      requireGit: true,
    });
    expect(project).toMatchObject({
      root: repo,
      source: 'argument',
      top: repo,
    });
    const plain = await tempDir('tls-arg-');
    await expect(
      resolveProject({
        argument: plain,
        clientRoots: async () => [],
        ancestorProject: async () => null,
        requireGit: true,
      })
    ).rejects.toThrow(
      `${plain} (from argument) is not inside a git repository`
    );
  });
});

describe('file checks and the leftover sweep (F10, F12)', () => {
  const fsp =
    jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');

  it('looks at no more than 64 files at once', async () => {
    const root = await makeRepo();
    await mkdir(path.join(root, 'many'));
    await Promise.all(
      Array.from({ length: 300 }, (_, i) =>
        writeFile(path.join(root, 'many', `f${i}.ts`), 'export const a = 1;\n')
      )
    );
    const realLstat = fsp.lstat;
    let inFlight = 0;
    let most = 0;
    const lstat = jest.spyOn(fsp, 'lstat').mockImplementation((async (
      ...args: Parameters<typeof realLstat>
    ) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      try {
        await new Promise((r) => setTimeout(r, 1));
        return await realLstat(...args);
      } finally {
        inFlight -= 1;
      }
    }) as typeof realLstat);
    try {
      const map = text(
        await handlersFor(root).handleRepoMap({ tokenBudget: 50 })
      );
      expect(map).toContain('project: ');
    } finally {
      lstat.mockRestore();
    }
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(64);
  });

  it('logs a failed leftover sweep and still builds', async () => {
    const root = await makeRepo();
    await mkdir(path.join(root, INDEX_DIR));
    const realReaddir = fsp.readdir;
    const spy = jest.spyOn(fsp, 'readdir').mockImplementation((async (
      ...args: Parameters<typeof realReaddir>
    ) => {
      if (String(args[0]).endsWith(INDEX_DIR))
        throw new Error('EACCES simulated');
      return realReaddir(...args);
    }) as typeof realReaddir);
    const quiet = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      expect(await buildIndex(root)).toMatchObject({ kind: 'built' });
      expect(quiet).toHaveBeenCalledWith(
        expect.stringContaining('could not sweep leftovers in')
      );
    } finally {
      spy.mockRestore();
      quiet.mockRestore();
    }
  });
});

describe('writeFileAtomic', () => {
  it('lets a reader see the old file or the new one, never half, and leaves no temp file', async () => {
    const dir = await tempDir('tls-atomic-');
    const file = path.join(dir, 'index.json');
    const old = JSON.stringify({ v: 'old' });
    const next = JSON.stringify({ v: 'x'.repeat(8 * 1024 * 1024) });
    await writeFile(file, old);

    let writing = true;
    const write = writeFileAtomic(file, next).finally(() => (writing = false));
    const seen = new Set<string>();
    while (writing) {
      const content = await readFile(file, 'utf8');
      expect([old, next]).toContain(content);
      seen.add(content === old ? 'old' : 'new');
    }
    await write;
    expect(await readFile(file, 'utf8')).toBe(next);
    expect(seen.has('old')).toBe(true);
    expect(await readdir(dir)).toEqual(['index.json']);
  });
});
