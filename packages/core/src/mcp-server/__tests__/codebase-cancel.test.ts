/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import fs, {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  ensureRepoMap,
  INDEX_DIR,
  runningBuild,
  SERVER_ERROR_RETRY_DELAY_MS,
} from '../../lib/code-index/code-index';
import { CodebaseHandlers } from '../handlers/codebase';
import { ANSWER_WITHIN_MS, PROGRESS_EVERY_MS } from '../tool-call';

const FILES = 40;
const text = (r: { content: { text: string }[] }) => r.content[0].text;
let fetchMock: jest.SpiedFunction<typeof fetch>;
let root: string;
let handlers: CodebaseHandlers;

const embedding = () =>
  new Response(JSON.stringify({ embedding: [1, 2, 3] }), { status: 200 });
/** An Ollama that answers a query, and a file's text only when it is stopped. */
const neverEmbedsFiles = () =>
  fetchMock.mockImplementation((_url, init) => {
    const isFile = JSON.parse(String(init?.body)).prompt.includes('\n');
    if (!isFile) return Promise.resolve(embedding());
    // Like the real fetch: a signal that is aborted already sends nothing.
    if (init?.signal?.aborted) return Promise.reject(init.signal.reason);
    return new Promise((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    );
  });

/** Calls `then` when the scan has read `count` source files; counts them all. */
function onRead(count: number, then: () => void | Promise<void>) {
  const real = fs.readFile;
  const read = { files: 0 };
  jest.spyOn(fs, 'readFile').mockImplementation((async (
    ...args: Parameters<typeof real>
  ) => {
    if (String(args[0]).endsWith('.ts') && ++read.files === count) await then();
    return real(...args);
  }) as typeof real);
  return read;
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'tls-cancel-')));
  execFileSync('git', ['init', '-q'], { cwd: root });
  await mkdir(path.join(root, 'src'));
  for (let i = 0; i < FILES; i++)
    await writeFile(
      path.join(root, `src/f${String(i).padStart(2, '0')}.ts`),
      `export function widget${i}() {\n  return ${i};\n}\n`
    );
  handlers = new CodebaseHandlers(async () => [root]);
  // Set again each time: restoreAllMocks below would let the real one through.
  fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new TypeError('fetch failed'));
});
afterEach(async () => {
  jest.useRealTimers();
  await runningBuild(root)?.done;
  jest.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

describe('a cancelled call stops reading', () => {
  const cancelAfter = (count: number) => {
    const stop = new AbortController();
    const read = onRead(count, () => stop.abort());
    return { call: { signal: stop.signal }, read };
  };

  it('repo_map, and the next call goes on from there', async () => {
    const { call, read } = cancelAfter(5);
    await handlers.handleRepoMap({}, call);
    expect(read.files).toBe(5);

    const map = await ensureRepoMap(root);
    expect(map).toMatchObject({ reread: FILES - 5, unread: 0 });
    expect(map.files).toHaveLength(FILES);
  });

  it('repo_map, but not while another call waits for the same map', async () => {
    const { call, read } = cancelAfter(5);
    const cancelled = handlers.handleRepoMap({}, call);
    const other = handlers.handleRepoMap({});
    await cancelled;
    expect(text(await other)).toContain(`widget${FILES - 1}`);
    expect(read.files).toBe(FILES);
  });

  it('repo_map, and a call that comes before it has saved waits for that', async () => {
    const stop = new AbortController();
    let next: ReturnType<typeof ensureRepoMap> | undefined;
    const read = onRead(5, () => {
      stop.abort();
      next = ensureRepoMap(root);
    });
    await handlers.handleRepoMap({}, { signal: stop.signal });
    expect(await next).toMatchObject({ reread: FILES - 5, unread: 0 });
    expect(read.files).toBe(FILES); // no file was read twice
  });

  it('code_search, in its text matches', async () => {
    const { call, read } = cancelAfter(5);
    await handlers.handleCodeSearch({ query: 'widget' }, call);
    expect(read.files).toBe(5);
  });

  it('discover_stack', async () => {
    const stop = new AbortController();
    const real = fs.readdir;
    const readdir = jest.spyOn(fs, 'readdir').mockImplementation((async (
      ...args: Parameters<typeof real>
    ) => {
      stop.abort();
      return real(...args);
    }) as unknown as typeof real);
    await handlers.handleDiscoverStack({ root }, { signal: stop.signal });
    expect(readdir).toHaveBeenCalledTimes(1); // src was not opened
  });

  it.each([
    ['repo_map', 'handleRepoMap'],
    ['code_search', 'handleCodeSearch'],
  ] as const)('%s, before git has listed the files', async (_, tool) => {
    const read = onRead(1, () => {});
    const r = await handlers[tool](
      { query: 'widget' },
      { signal: AbortSignal.abort() }
    );
    expect(r.isError).toBe(true);
    expect(read.files).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the background index build', () => {
  it('goes on when the call that waits for it is cancelled', async () => {
    fetchMock.mockImplementation(async () => embedding());
    await handlers.handleCodeSearch({ query: 'widget' });
    await runningBuild(root)?.done;
    await writeFile(path.join(root, 'src/f00.ts'), 'export const a = 1;\n\n');

    neverEmbedsFiles();
    const stop = new AbortController();
    const stopping = new AbortController();
    const started = Date.now();
    const search = handlers.handleCodeSearch(
      { query: 'widget' },
      { signal: stop.signal, stopping: stopping.signal }
    );
    while (!runningBuild(root)) await new Promise((r) => setTimeout(r, 5));
    stop.abort();
    await search; // it waits 10 s for a small build when not cancelled
    expect(Date.now() - started).toBeLessThan(5000);
    const build = runningBuild(root);
    expect(build).toBeDefined();

    stopping.abort();
    expect(await build?.done).toMatchObject({ kind: 'failed' });
  });

  it('stops with the server, keeps what it has, and frees its lock', async () => {
    const stopping = new AbortController();
    let files = 0;
    fetchMock.mockImplementation(async (_url, init) => {
      const isFile = JSON.parse(String(init?.body)).prompt.includes('\n');
      if (isFile && ++files === 3) stopping.abort();
      init?.signal?.throwIfAborted();
      return embedding();
    });
    await handlers.handleCodeSearch(
      { query: 'widget' },
      { stopping: stopping.signal }
    );
    await runningBuild(root)?.done;
    expect(files).toBe(3);
    const index = await readFile(path.join(root, INDEX_DIR, 'index.json'));
    expect(Object.keys(JSON.parse(String(index)).files)).toHaveLength(2);
    expect(await fs.readdir(path.join(root, INDEX_DIR))).not.toContain(
      'build.lock'
    );
  });

  it('stops with the server in the pause before it tries a file again', async () => {
    const stopping = new AbortController();
    let stoppedAt = 0;
    fetchMock.mockImplementation(async (_url, init) => {
      const isFile = JSON.parse(String(init?.body)).prompt.includes('\n');
      if (isFile) return new Response('busy', { status: 503 });
      // The file's error is followed by a probe, and that by the pause.
      if (runningBuild(root))
        setTimeout(() => {
          stoppedAt = Date.now();
          stopping.abort();
        }, 100);
      return embedding();
    });
    await handlers.handleCodeSearch(
      { query: 'widget' },
      { stopping: stopping.signal }
    );
    await runningBuild(root)?.done;
    expect(stoppedAt).toBeGreaterThan(0);
    expect(Date.now() - stoppedAt).toBeLessThan(
      SERVER_ERROR_RETRY_DELAY_MS / 2
    );
  });
});

describe('a very slow folder', () => {
  // Only the timers of the time limit: git and the disk run for real.
  const slowAfter = (count: number, ms: number) => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'Date'],
    });
    return onRead(count, () => {
      jest.advanceTimersByTime(ms);
    });
  };

  it('repo_map answers in time, says it was cut short, and goes on next time', async () => {
    const read = slowAfter(5, ANSWER_WITHIN_MS);
    const r = await handlers.handleRepoMap({});
    expect(r.isError).toBe(false);
    expect(text(r)).toContain('repo_map was cut short after 100 s');
    expect(text(r)).toContain(`${FILES - 5} of ${FILES} files`);
    expect(text(r)).toContain('widget4()');
    expect(read.files).toBe(5);
    expect(text(await handlers.handleRepoMap({}))).not.toContain('cut short');
    expect(read.files).toBe(FILES);
  });

  it('code_search gives the matches it has and says it was cut short', async () => {
    slowAfter(5, ANSWER_WITHIN_MS);
    const r = await handlers.handleCodeSearch({ query: 'widget' });
    expect(text(r)).toContain('code_search was cut short after 100 s');
    expect(text(r)).toContain('src/f00.ts:1:');
  });

  it('discover_stack says it was cut short', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const real = fs.readdir;
    jest.spyOn(fs, 'readdir').mockImplementation((async (
      ...args: Parameters<typeof real>
    ) => {
      jest.advanceTimersByTime(ANSWER_WITHIN_MS);
      return real(...args);
    }) as unknown as typeof real);
    const r = await handlers.handleDiscoverStack({ root });
    expect(JSON.parse(text(r)).incomplete).toContain('was cut short');
  });

  it('sends progress instead when the client takes it, and finishes', async () => {
    slowAfter(5, ANSWER_WITHIN_MS * 2);
    const progress = jest.fn();
    const r = await handlers.handleRepoMap({}, { progress });
    expect(text(r)).not.toContain('cut short');
    expect(text(r)).toContain(`widget${FILES - 1}()`);
    expect(progress).toHaveBeenCalledTimes(
      (ANSWER_WITHIN_MS * 2) / PROGRESS_EVERY_MS
    );
    expect(progress).toHaveBeenLastCalledWith('repo_map is still running');
  });
});
