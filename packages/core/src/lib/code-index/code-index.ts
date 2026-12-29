/**
 * The local code index behind the `repo_map` and `code_search` MCP tools,
 * shared by their handlers (src/mcp-server/handlers/codebase.ts) and the
 * `index:build` script (scripts/build-index.ts).
 *
 * Files: only what git would show, minus `.tls-index-ignore` and a deny list
 * of key and credential names (project.ts), so git-ignored or opted-out
 * secrets, logs and data never enter the map, the index or a result. A
 * folder that is not a git repository is refused.
 *
 * Storage: `<project>/.tls-index/`, a real folder that ignores itself
 * (`.gitignore` = `*`). Every file there is written atomically (temp file +
 * rename). When the folder cannot be used or written, the tools answer from
 * memory and say why.
 *
 * Embedding builds run one at a time per project (build-lock.ts). Each file's
 * record holds the hash of the exact content that was embedded, and its
 * mtime/size from before that read, so a file that changes during a build is
 * seen as changed on the next call instead of being served as fresh.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import { untilAborted } from '../until-aborted';
import { tryAcquireBuildLock } from './build-lock';
import {
  CodeIndexError,
  git,
  INDEX_DIR,
  listVisible,
  sensitiveReason,
} from './project';

export { CodeIndexError, INDEX_DIR };

const MAP_FILE = 'repo_map.json';
const INDEX_FILE = 'index.json';
const LOCK_FILE = 'build.lock';
const FORMAT_VERSION = 1;

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  '.git',
  INDEX_DIR,
  'coverage',
  '.cache',
]);
// prettier-ignore
const VALID_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.md', '.py', '.go', '.java',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.rb', '.php', '.swift',
  '.kt', '.rs', '.css', '.html', '.json', '.yml', '.yaml', '.toml',
  '.sh', '.sql',
]);

/** Larger files (bundles, lock files, data dumps) are left out. */
export const MAX_FILE_BYTES = 256 * 1024;
/** Files past this count, in path order, are left out (answers say so). */
export const MAX_FILES = 20_000;
/**
 * code_search re-embeds up to this many changed files before answering; with
 * more it searches the existing index, says it is stale and refreshes in the
 * background.
 */
export const INLINE_REEMBED_MAX_FILES = 5;
/** code_search waits this long for that re-embed, then answers stale. */
export const INLINE_REEMBED_TIMEOUT_MS = 10_000;
const CHUNK_MAX_LINES = 60;
/** Chunk text kept and sent to the embedding model is cut at this length. */
export const CHUNK_MAX_CHARS = 4_000;
const EMBED_TIMEOUT_MS = 30_000;
/** Temp and claim files older than this in the index folder are removed. */
const SWEEP_AGE_MS = 60 * 60_000;
/** A file the model rejected is tried again after this, even if unchanged. */
export const SKIP_RETRY_MS = 60 * 60_000;
/** A file skipped after a server error (429, 5xx) is tried again sooner. */
export const SERVER_SKIP_RETRY_MS = 5 * 60_000;
/** A chunk that got a 429 or 5xx while the probe works is tried once more. */
export const SERVER_ERROR_RETRY_DELAY_MS = 2_000;
/**
 * Embedded after a file fails with a rejection or a server error: if this
 * fails too, Ollama or the model is the problem, not the file.
 */
const PROBE_TEXT = 'ok';
/** At most this many file checks (lstat, realpath) run at once. */
const STAT_CONCURRENCY = 64;
/** Answers that may be about this input only (a build probes to tell). */
const REJECTED_STATUSES = [400, 413, 422];
const SERVER_ERROR_STATUSES = [429, 500, 502, 503, 504];

/** Ollama or the embedding model cannot be used; text search still works. */
export class EmbeddingUnavailableError extends CodeIndexError {}
/**
 * Ollama answered 429 or a 5xx for one input: busy or failing, or choking on
 * that input. A query counts it as unavailable; a build probes to tell.
 */
export class EmbeddingServerError extends EmbeddingUnavailableError {}
/** The model refused one input; that file is skipped, the build goes on. */
export class EmbeddingRejectedError extends CodeIndexError {}

export interface SelectedFile {
  rel: string;
  abs: string;
  mtimeMs: number;
  size: number;
}

export interface Selection {
  root: string;
  files: SelectedFile[];
  skipped: {
    oversize: number;
    /** Symbolic links, and files whose real path is outside the project. */
    link: number;
    sensitive: number;
    /** Past MAX_FILES. */
    capped: number;
  };
  /** Why the `.tls-index` folder is not used (answers come from memory). */
  cacheProblem: string | null;
}

const indexPath = (root: string, name: string) =>
  path.join(root, INDEX_DIR, name);

const sha256 = (text: string) =>
  crypto.createHash('sha256').update(text).digest('hex');

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** Why the index folder cannot be used, or null. */
async function indexDirProblem(
  root: string,
  signal?: AbortSignal
): Promise<string | null> {
  const dir = path.join(root, INDEX_DIR);
  const info = await fs.lstat(dir).catch(() => null);
  if (info && (info.isSymbolicLink() || !info.isDirectory())) {
    return `${dir} is a symbolic link or not a folder, so no index is kept there; remove it and the tools recreate it as a folder`;
  }
  const tracked = await git({
    cwd: root,
    args: ['ls-files', '-c', '-z', '--', INDEX_DIR],
    signal,
  });
  if (tracked.length > 0) {
    return `git tracks files in ${dir}, so index files would be committed; untrack them with \`git rm -r --cached ${INDEX_DIR}\``;
  }
  return null;
}

/** Creates the index folder with a `.gitignore` that ignores all of it. */
async function ensureIndexDir(root: string): Promise<void> {
  const dir = path.join(root, INDEX_DIR);
  await fs.mkdir(dir, { recursive: true });
  const info = await fs.lstat(dir);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new CodeIndexError(
      `${dir} is a symbolic link or not a folder; remove it and the tools recreate it as a folder.`
    );
  }
  try {
    await fs.writeFile(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
}

/**
 * Writes via a unique temp file and a rename, so a reader sees the old file
 * or the new one, never half of one.
 */
export async function writeFileAtomic(
  file: string,
  content: string
): Promise<void> {
  const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, content, 'utf8');
    await fs.rename(temp, file);
  } catch (e) {
    await fs.rm(temp, { force: true });
    throw e;
  }
}

async function writeIndexFile(
  root: string,
  name: string,
  data: unknown
): Promise<void> {
  await ensureIndexDir(root);
  await writeFileAtomic(indexPath(root, name), JSON.stringify(data));
}

/**
 * Removes temp and claim files an interrupted run left in the folder. Its
 * own failures are logged, never fatal: a leftover costs only disk space.
 */
async function sweepLeftovers(root: string): Promise<void> {
  const dir = path.join(root, INDEX_DIR);
  try {
    for (const name of await fs.readdir(dir)) {
      if (!name.endsWith('.tmp') && !name.includes('.claim.')) continue;
      const file = path.join(dir, name);
      const info = await fs.lstat(file).catch(() => null);
      if (info && Date.now() - info.mtimeMs > SWEEP_AGE_MS) {
        await fs.rm(file, { force: true });
      }
    }
  } catch (e) {
    console.error(
      `[code-index] could not sweep leftovers in ${dir}: ${(e as Error).message}`
    );
  }
}

/** `run` over `items` with at most `limit` calls in flight; results in order. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await run(items[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  return results;
}

/** Source-like files only: the extension list, no build or dot folders. */
const isEligible = (rel: string) =>
  VALID_EXTS.has(path.extname(rel)) &&
  !rel
    .split('/')
    .some((part) => IGNORED_DIRS.has(part) || part.startsWith('.'));

/**
 * The files the index covers, from the project folder `projectRoot`
 * (resolveProject): what git would show minus `.tls-index-ignore`
 * (project.ts), filtered by extension and folder, not sensitive, regular
 * files only (no symbolic links), inside the project after resolving links,
 * under MAX_FILE_BYTES, then the first MAX_FILES in path order. Every
 * exclusion is counted. At most STAT_CONCURRENCY files are looked at at once.
 * When `signal` aborts, it stops and throws the signal's reason.
 */
export async function selectFiles(
  projectRoot: string,
  signal?: AbortSignal
): Promise<Selection> {
  const root = await fs.realpath(projectRoot).catch(() => {
    throw new CodeIndexError(
      `the project folder ${projectRoot} does not exist. Open the MCP client in the project folder.`
    );
  });
  const skipped = { oversize: 0, link: 0, sensitive: 0, capped: 0 };
  const visible = await listVisible({ root, signal });
  const names = visible.filter(isEligible).filter((rel) => {
    if (!sensitiveReason(rel)) return true;
    skipped.sensitive += 1;
    return false;
  });
  const stamped = await mapLimit(
    names,
    STAT_CONCURRENCY,
    async (rel): Promise<SelectedFile | null> => {
      signal?.throwIfAborted();
      const abs = path.join(root, rel);
      const info = await fs.lstat(abs).catch(() => null);
      if (!info) return null; // tracked but deleted
      const real = await fs.realpath(abs).catch(() => null);
      if (!info.isFile() || !real?.startsWith(root + path.sep)) {
        skipped.link += 1;
        return null;
      }
      if (info.size > MAX_FILE_BYTES) {
        skipped.oversize += 1;
        return null;
      }
      const file: SelectedFile = {
        rel,
        abs,
        mtimeMs: info.mtimeMs,
        size: info.size,
      };
      return file;
    }
  );
  const files = stamped
    .filter((f): f is SelectedFile => f !== null)
    .sort((a, b) => (a.rel < b.rel ? -1 : 1));
  skipped.capped = Math.max(0, files.length - MAX_FILES);
  return {
    root,
    files: files.slice(0, MAX_FILES),
    skipped,
    cacheProblem: await indexDirProblem(root, signal),
  };
}

/** The lines every answer carries about what was left out, or ''. */
export function describeSelection(selection: Selection): string {
  const { oversize, link, sensitive, capped } = selection.skipped;
  const lines: string[] = [];
  const parts = [
    oversize && `${oversize} over ${MAX_FILE_BYTES} bytes`,
    link && `${link} symbolic links or outside the project`,
    sensitive && `${sensitive} with key or credential names`,
  ].filter(Boolean);
  if (parts.length > 0) {
    lines.push(
      `skipped: ${parts.join(', ')} (by design; fix: read a large file with read_region, and list files you never want searched in .tls-index-ignore)`
    );
  }
  if (capped > 0) {
    lines.push(
      `file cap hit: kept the first ${MAX_FILES} of ${MAX_FILES + capped} files in path order; ${capped} left out (fix: list generated or vendored folders in .tls-index-ignore, or open a smaller folder as the project)`
    );
  }
  if (selection.cacheProblem) {
    lines.push(`index folder not used: ${selection.cacheProblem}`);
  }
  return lines.join('\n');
}

interface RawChunk {
  startLine: number;
  endLine: number;
  symbol: string | null;
  text: string;
}

/**
 * Kinds of file the general patterns misread: there `# ` starts a comment, not
 * a heading, and a line such as `type git` declares nothing. Null: the file
 * has no declarations.
 */
const DECLARATIONS = new Map<string, RegExp | null>([
  ['.sh', /^(?:function\s+|(?=[\w:.-]+\s*\(\s*\)))([\w:.-]+)/],
  [
    '.sql',
    /^create\s+(?:or\s+replace\s+)?(?:(?:temp|temporary|unique|materialized)\s+)?(?:table|view|function|procedure|trigger|type|index)\s+(?:if\s+not\s+exists\s+)?([\w."]+)/i,
  ],
  ['.toml', null],
]);

/**
 * Splits a file into chunks for embedding at symbol or heading lines, or
 * every CHUNK_MAX_LINES lines; each text is cut at CHUNK_MAX_CHARS.
 */
function chunkFile(content: string, rel: string): RawChunk[] {
  const own = DECLARATIONS.get(path.extname(rel));
  const lines = content.split('\n');
  const chunks: RawChunk[] = [];
  let current: string[] = [];
  let startLine = 1;
  let symbol: string | null = null;
  const flush = (endLine: number) => {
    if (current.length > 0) {
      const text = current.join('\n').slice(0, CHUNK_MAX_CHARS);
      chunks.push({ startLine, endLine, symbol, text });
    }
  };
  const symbolRegex =
    /^(?:export\s+)?(?:const|let|var|function|class|interface|type)\s+([a-zA-Z0-9_]+)/;
  const headerRegex = /^#+\s+(.*)/;
  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const match =
      own === undefined
        ? lines[i].match(symbolRegex)?.[1] || lines[i].match(headerRegex)?.[1]
        : own?.exec(lines[i])?.[1];
    if (match && current.length > 0) {
      flush(lineNum - 1);
      current = [];
      startLine = lineNum;
      symbol = match;
    }
    current.push(lines[i]);
    if (current.length >= CHUNK_MAX_LINES) {
      flush(lineNum);
      current = [];
      startLine = lineNum + 1;
    }
  }
  flush(lines.length);
  return chunks;
}

/** Top-level declarations (functions, classes, const arrows), no bodies. */
function extractSignatures(content: string, rel: string): string[] {
  const own = DECLARATIONS.get(path.extname(rel));
  const sigRegex =
    /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type)\s+([a-zA-Z0-9_<>\s]+)(?:\(.*?\))?(?:[^{]*)/;
  const constFuncRegex =
    /^(?:export\s+)?const\s+([a-zA-Z0-9_]+)\s*=\s*(?:async\s*)?(?:\(.*?\)|[^=]*?)\s*=>/;
  const signatures: string[] = [];
  for (const line of content.split('\n')) {
    const isDeclaration =
      own === undefined
        ? sigRegex.test(line) || constFuncRegex.test(line)
        : own?.test(line);
    if (isDeclaration) {
      signatures.push(line.trim().replace(/\s*{\s*$/, ''));
    }
  }
  return signatures;
}

async function readJson(file: string): Promise<unknown> {
  const text = await readIfPresent(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null; // unreadable: rebuilt like a missing file
  }
}

// ---------------------------------------------------------------- repo map

const mapEntrySchema = z.object({
  mtimeMs: z.number(),
  size: z.number(),
  hash: z.string(),
  signatures: z.array(z.string()),
});
const mapFileSchema = z.object({
  version: z.literal(FORMAT_VERSION),
  files: z.record(z.string(), mapEntrySchema),
});
type MapEntry = z.infer<typeof mapEntrySchema>;

export interface RepoMap {
  files: { path: string; signatures: string[] }[];
  selection: Selection;
  /** Files read again because they were new or changed (0: map was current). */
  reread: number;
  /** New or changed files not read yet, because the refresh was stopped. */
  unread: number;
  /** Set when the map could not be saved; the map itself is current. */
  note: string | null;
}

/**
 * When `signal` aborts while files are read, reading ends and what was read is
 * saved and returned (`unread` counts the rest), so the next call goes on there.
 */
async function refreshRepoMap(
  root: string,
  signal: AbortSignal
): Promise<RepoMap> {
  const selection = await selectFiles(root, signal);
  const useCache = selection.cacheProblem === null;
  const old = mapFileSchema.safeParse(
    useCache ? await readJson(indexPath(root, MAP_FILE)) : null
  );
  const previous = old.success ? old.data.files : {};
  const files: Record<string, MapEntry> = {};
  let reread = 0;
  let unread = 0;
  for (const file of selection.files) {
    const before = previous[file.rel];
    if (before?.mtimeMs === file.mtimeMs && before.size === file.size) {
      files[file.rel] = before;
      continue;
    }
    if (signal.aborted) {
      unread += 1;
      if (before) files[file.rel] = before;
      continue;
    }
    const content = await readIfPresent(file.abs);
    if (content === null) continue; // deleted since git listed it
    reread += 1;
    const hash = sha256(content);
    files[file.rel] = {
      mtimeMs: file.mtimeMs,
      size: file.size,
      hash,
      signatures:
        before?.hash === hash
          ? before.signatures
          : extractSignatures(content, file.rel),
    };
  }
  const removed = Object.keys(previous).some((rel) => !(rel in files));
  let note: string | null = null;
  if (useCache && (!old.success || reread > 0 || removed)) {
    try {
      await writeIndexFile(root, MAP_FILE, { version: FORMAT_VERSION, files });
    } catch (e) {
      note = `map not saved (${(e as Error).message}); the map below is current but is rebuilt on each call until ${path.join(root, INDEX_DIR)} can be written.`;
    }
  }
  return {
    files: Object.entries(files)
      .filter(([, entry]) => entry.signatures.length > 0)
      .map(([rel, entry]) => ({ path: rel, signatures: entry.signatures })),
    selection,
    reread,
    unread,
    note,
  };
}

interface MapRun {
  map: Promise<RepoMap>;
  /** The calls that wait for it. The last one to leave stops it. */
  waiting: number;
  stop: AbortController;
}
const mapRuns = new Map<string, MapRun>();

/**
 * The current repo map: built when missing, and new or changed files (by
 * mtime and size, then content hash) read again before answering. No
 * embeddings are needed. Concurrent calls for one project (by real path)
 * share one refresh. When `signal` aborts, the call leaves: while others still
 * wait it throws the signal's reason, else the refresh stops too and the map
 * holds what it had read.
 */
export async function ensureRepoMap(
  projectRoot: string,
  signal?: AbortSignal
): Promise<RepoMap> {
  const root = await fs
    .realpath(projectRoot)
    .catch(() => path.resolve(projectRoot));
  signal?.throwIfAborted();
  let run = mapRuns.get(root);
  // A refresh that is stopping saves what it read: wait, and go on from there.
  while (run?.stop.signal.aborted) {
    await untilAborted(Promise.allSettled([run.map]), signal);
    run = mapRuns.get(root);
  }
  run ??= startMapRun(root);
  return waitForMap(run, signal);
}

/** The run's map for one more call, which leaves when `signal` aborts. */
function waitForMap(run: MapRun, signal?: AbortSignal): Promise<RepoMap> {
  run.waiting += 1;
  let leave = () => {};
  const left = new Promise<never>((_, reject) => {
    leave = () => {
      run.waiting -= 1;
      if (run.waiting > 0) reject(signal?.reason);
      else run.stop.abort(signal?.reason);
    };
  });
  signal?.addEventListener('abort', leave, { once: true });
  return Promise.race([run.map, left]).finally(() =>
    signal?.removeEventListener('abort', leave)
  );
}

function startMapRun(root: string): MapRun {
  const stop = new AbortController();
  const map = refreshRepoMap(root, stop.signal).finally(() =>
    mapRuns.delete(root)
  );
  const run: MapRun = { map, waiting: 0, stop };
  mapRuns.set(root, run);
  return run;
}

// ---------------------------------------------------------------- embeddings

export const embedModel = () => process.env.EMBED_MODEL || 'nomic-embed-text';
const ollamaUrl = () =>
  process.env.OLLAMA_URL || 'http://localhost:11434/api/embeddings';

const embeddingResponse = z.object({ embedding: z.array(z.number()).min(1) });

/**
 * One embedding from the local Ollama. Throws EmbeddingRejectedError when
 * the model refuses this input (HTTP 400, 413 or 422), EmbeddingServerError
 * for 429, 500 and 502-504 (busy, failing, or choking on this input), and
 * EmbeddingUnavailableError for everything else: no connection, timeout,
 * model missing (404), auth (401, 403), no embedding in the answer. Each
 * names the fix that fits its cause. When `signal` aborts, it throws the
 * signal's reason.
 */
export async function embedText(
  text: string,
  signal?: AbortSignal
): Promise<number[]> {
  const url = ollamaUrl();
  const model = embedModel();
  const timeout = AbortSignal.timeout(EMBED_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: text }),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
  } catch (e) {
    signal?.throwIfAborted();
    const err = e as Error & { cause?: Error };
    throw new EmbeddingUnavailableError(
      `Ollama is not reachable at ${url} (${err.cause?.message ?? err.message}); fix: start it with \`ollama serve\`, or set OLLAMA_URL to where it runs.`
    );
  }
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).slice(0, 200);
    const answer = `Ollama at ${url} answered ${response.status} for embedding model ${model}${body ? ` (${body})` : ''}`;
    if (REJECTED_STATUSES.includes(response.status)) {
      throw new EmbeddingRejectedError(answer);
    }
    if (SERVER_ERROR_STATUSES.includes(response.status)) {
      throw new EmbeddingServerError(
        `${answer}; fix: Ollama is busy or failing, so check \`ollama ps\` and its log, then call again.`
      );
    }
    throw new EmbeddingUnavailableError(
      response.status === 404
        ? `${answer}; fix: pull the model with \`ollama pull ${model}\`, or set EMBED_MODEL to one you have.`
        : `${answer}; fix: check that OLLAMA_URL points at Ollama itself and that nothing in between asks for a login.`
    );
  }
  const parsed = embeddingResponse.safeParse(
    await response.json().catch(() => null)
  );
  if (!parsed.success) {
    throw new EmbeddingUnavailableError(
      `Ollama at ${url} answered without an embedding for model ${model}; fix: check that ${model} is an embedding model (\`ollama show ${model}\`), or set EMBED_MODEL.`
    );
  }
  return parsed.data.embedding;
}

const chunkSchema = z.object({
  path: z.string(),
  startLine: z.number(),
  endLine: z.number(),
  symbol: z.string().nullable(),
  text: z.string(),
  embedding: z.array(z.number()),
});
const fileRecordSchema = z.object({
  mtimeMs: z.number(),
  size: z.number(),
  hash: z.string(),
  /**
   * Why the model rejected this content, and when; retried when it changes
   * or after SKIP_RETRY_MS (SERVER_SKIP_RETRY_MS for a server error).
   */
  skipped: z.string().optional(),
  skippedAt: z.number().optional(),
  skipKind: z.enum(['rejected', 'server-error']).optional(),
});
const indexSchema = z.object({
  version: z.literal(FORMAT_VERSION),
  model: z.string(),
  files: z.record(z.string(), fileRecordSchema),
  chunks: z.array(z.unknown()),
});
export type Chunk = z.infer<typeof chunkSchema>;
export type IndexData = Omit<z.infer<typeof indexSchema>, 'chunks'> & {
  chunks: Chunk[];
};

/**
 * The embedding index, or null when it is missing, unreadable, from an older
 * format or made with another embedding model (all rebuilt from scratch).
 */
export async function loadIndex(
  projectRoot: string
): Promise<IndexData | null> {
  const parsed = indexSchema.safeParse(
    await readJson(indexPath(projectRoot, INDEX_FILE))
  );
  if (!parsed.success || parsed.data.model !== embedModel()) return null;
  const chunks = parsed.data.chunks.filter(
    (c): c is Chunk => chunkSchema.safeParse(c).success
  );
  return { ...parsed.data, chunks };
}

const retryDue = (entry: {
  skipped?: string;
  skippedAt?: number;
  skipKind?: 'rejected' | 'server-error';
}) =>
  entry.skipped !== undefined &&
  Date.now() - (entry.skippedAt ?? 0) >=
    (entry.skipKind === 'server-error' ? SERVER_SKIP_RETRY_MS : SKIP_RETRY_MS);

/**
 * What the index no longer matches: selected files that are new, whose
 * mtime or size differ, or whose rejection is due for a retry; and indexed
 * files no longer selected (removed, newly ignored or opted out).
 */
export function staleFiles(
  index: IndexData | null,
  selection: Selection
): { changed: SelectedFile[]; removed: string[] } {
  const current = new Set(selection.files.map((f) => f.rel));
  return {
    changed: selection.files.filter((file) => {
      const entry = index?.files[file.rel];
      return (
        entry?.mtimeMs !== file.mtimeMs ||
        entry.size !== file.size ||
        retryDue(entry)
      );
    }),
    removed: Object.keys(index?.files ?? {}).filter((rel) => !current.has(rel)),
  };
}

export interface BuildProgress {
  done: number;
  total: number;
}

export type BuildOutcome =
  | { kind: 'built'; embedded: number; skipped: number }
  | { kind: 'held-elsewhere'; pid: number | null; lockFile: string }
  | { kind: 'failed'; message: string };

export interface BuildTicket {
  progress: BuildProgress;
  /**
   * Settles once the build holds the lock and knows its file count (null),
   * or found the lock held by another process.
   */
  started: Promise<{ heldByPid: number | null; lockFile: string } | null>;
  /** Never rejects. */
  done: Promise<BuildOutcome>;
}

const builds = new Map<string, BuildTicket>();
const lastOutcomes = new Map<string, BuildOutcome>();

/** The build running in this process for the project (real path), if any. */
export const runningBuild = (root: string): BuildTicket | undefined =>
  builds.get(root);

/** How the last build for the project in this process ended, if any. */
export const lastBuildOutcome = (root: string): BuildOutcome | undefined =>
  lastOutcomes.get(root);

interface BuildInput {
  selection: Selection;
  signal?: AbortSignal;
  progress: BuildProgress;
  log: (line: string) => void;
  markStarted: (
    heldBy: { heldByPid: number | null; lockFile: string } | null
  ) => void;
}

async function build(input: BuildInput): Promise<BuildOutcome> {
  const { selection, log } = input;
  const root = selection.root;
  if (selection.cacheProblem) {
    return { kind: 'failed', message: selection.cacheProblem };
  }
  await ensureIndexDir(root);
  const lockFile = indexPath(root, LOCK_FILE);
  const attempt = await tryAcquireBuildLock(lockFile);
  if ('heldBy' in attempt) {
    input.markStarted({ heldByPid: attempt.heldBy, lockFile });
    return { kind: 'held-elsewhere', pid: attempt.heldBy, lockFile };
  }
  const { lock } = attempt;
  try {
    await sweepLeftovers(root);
    return await embedAndWrite({ ...input, verify: lock.verify });
  } finally {
    // A failed release must not turn a finished build into a failed one.
    await lock.release().catch((e: Error) => {
      log(`could not remove the build lock ${lockFile}: ${e.message}`);
      console.error(`[code-index] lock release failed: ${e.message}`);
    });
  }
}

async function embedAndWrite(
  input: BuildInput & { verify: () => Promise<boolean> }
): Promise<BuildOutcome> {
  const { selection, progress, log, signal } = input;
  const root = selection.root;
  const index: IndexData = (await loadIndex(root)) ?? {
    version: FORMAT_VERSION,
    model: embedModel(),
    files: {},
    chunks: [],
  };
  const { changed, removed } = staleFiles(index, selection);
  progress.total = changed.length;
  input.markStarted(null);
  const files = { ...index.files };
  const replaced = new Map<string, Chunk[]>();
  let embedded = 0;
  let skipped = 0;
  let failure: Error | null = null;
  for (const file of changed) {
    if (signal?.aborted) {
      failure = new CodeIndexError('the build was stopped');
      break; // keep what is done, as below
    }
    const content = await readIfPresent(file.abs);
    if (content !== null) {
      const hash = sha256(content);
      const record = { mtimeMs: file.mtimeMs, size: file.size, hash };
      const before = files[file.rel];
      if (before?.hash === hash && !retryDue(before)) {
        files[file.rel] = { ...before, ...record };
      } else {
        try {
          const chunks: Chunk[] = [];
          for (const chunk of chunkFile(content, file.rel)) {
            const embedding = await embedChunk({
              text: chunk.text,
              rel: file.rel,
              signal,
            });
            chunks.push({ ...chunk, path: file.rel, embedding });
          }
          replaced.set(file.rel, chunks);
          files[file.rel] = record;
          embedded += 1;
          log(`embedded ${file.rel}`);
        } catch (e) {
          failure = await fileFailureVerdict({
            error: e as Error,
            rel: file.rel,
            signal,
          });
          if (failure) break; // keep what is done; the rest is retried next build
          const reason = (e as Error).message;
          const skipKind =
            e instanceof EmbeddingServerError ? 'server-error' : 'rejected';
          replaced.set(file.rel, []);
          files[file.rel] = {
            ...record,
            skipped: reason,
            skippedAt: Date.now(),
            skipKind,
          };
          skipped += 1;
          log(`skipped ${file.rel}: ${reason}`);
        }
      }
    }
    progress.done += 1;
  }
  for (const rel of removed) delete files[rel];
  if (failure && progress.done === 0 && removed.length === 0) {
    return { kind: 'failed', message: failure.message };
  }
  const current = new Set(selection.files.map((f) => f.rel));
  const chunks = [
    ...index.chunks.filter((c) => current.has(c.path) && !replaced.has(c.path)),
    ...[...replaced.values()].flat(),
  ];
  // A lock taken over means another process now builds and writes.
  if (!(await input.verify())) {
    return {
      kind: 'failed',
      message:
        'another process took over the build lock, so this build was dropped; its build writes the index',
    };
  }
  await writeIndexFile(root, INDEX_FILE, {
    version: FORMAT_VERSION,
    model: index.model,
    files,
    chunks,
  });
  if (failure) return { kind: 'failed', message: failure.message };
  return { kind: 'built', embedded, skipped };
}

const RETRY_ALL_FIX = `delete ${INDEX_DIR}/index.json to retry all files`;

/**
 * One chunk's embedding. After a 429 or 5xx while a tiny probe still
 * embeds, waits SERVER_ERROR_RETRY_DELAY_MS and tries the chunk once more;
 * a failed probe is thrown as the error that stops the build.
 */
async function embedChunk(input: {
  text: string;
  rel: string;
  signal?: AbortSignal;
}): Promise<number[]> {
  const { text, rel, signal } = input;
  try {
    return await embedText(text, signal);
  } catch (e) {
    if (!(e instanceof EmbeddingServerError)) throw e;
    const stop = await fileFailureVerdict({ error: e, rel, signal });
    if (stop) throw stop;
    const pause = new Promise((resolve) =>
      setTimeout(resolve, SERVER_ERROR_RETRY_DELAY_MS)
    );
    await untilAborted(pause, signal);
    return embedText(text, signal);
  }
}

/**
 * Null when the failed file is skipped (its failure was about that input:
 * a rejection, 400/413/422, or a server error, 429/5xx, after which a tiny
 * probe still embeds), else the error that stops the build: anything else
 * (unreachable, auth, model missing), or a probe that fails too, which shows
 * Ollama or the model is the problem, not the file. The probe's own error
 * names the fix for its cause.
 */
async function fileFailureVerdict(input: {
  error: Error;
  rel: string;
  signal?: AbortSignal;
}): Promise<Error | null> {
  const { error, rel } = input;
  const maybeTheFile =
    error instanceof EmbeddingRejectedError ||
    error instanceof EmbeddingServerError;
  if (!maybeTheFile) return error;
  try {
    await embedText(PROBE_TEXT, input.signal);
  } catch (probe) {
    return new EmbeddingUnavailableError(
      `embedding ${rel} failed (${error.message}) and then a tiny probe failed too, so Ollama or the model is the problem, not the file; no file was marked skipped. Probe: ${(probe as Error).message}`
    );
  }
  return null;
}

/** "N file(s) … (first cause) … fix" for the index's skipped files, or ''. */
export function skippedNote(index: IndexData): string {
  const skipped = Object.entries(index.files).filter(([, f]) => f.skipped);
  if (skipped.length === 0) return '';
  const [rel, first] = skipped[0];
  return `${skipped.length} file(s) are not in the semantic index: embedding failed for them while a probe still worked (first: ${rel}, ${first.skipped}). They are retried when they change or after ${SKIP_RETRY_MS / 60_000} min (${SERVER_SKIP_RETRY_MS / 60_000} min after a server error). Fix: shorten or split them, or ${RETRY_ALL_FIX} now.`;
}

const failureText = (root: string, e: Error) =>
  e instanceof CodeIndexError
    ? e.message
    : `${e.message}; fix: make sure ${path.join(root, INDEX_DIR)} can be written, then call code_search again`;

/**
 * Starts the one embedding build for the project, or returns the one already
 * running in this process. The build embeds the selection's new and changed
 * files (a file that fails with 400, 413, 422, 429 or 500-504 while a tiny
 * probe still embeds is skipped and recorded, and retried when it changes or
 * after SKIP_RETRY_MS, or SERVER_SKIP_RETRY_MS for a 429 or 5xx, whose chunk
 * is first tried once more after SERVER_ERROR_RETRY_DELAY_MS; any other
 * failure, or a failed probe, stops the build
 * without recording a skip for that file), drops files
 * no longer selected, and writes the index atomically while holding the
 * project's build lock. When another process holds that lock, nothing is
 * built and `started` names it. `signal` stops the build, which then keeps what
 * it has embedded; give the server's, never one call's: other calls join it.
 */
export function requestBuild(input: {
  selection: Selection;
  signal?: AbortSignal;
  log?: (line: string) => void;
}): BuildTicket {
  const root = input.selection.root;
  const existing = builds.get(root);
  if (existing) return existing;
  let markStarted: BuildInput['markStarted'] = () => undefined;
  const started: BuildTicket['started'] = new Promise((resolve) => {
    markStarted = resolve;
  });
  const progress: BuildProgress = { done: 0, total: 0 };
  const done = build({
    selection: input.selection,
    signal: input.signal,
    progress,
    log: input.log ?? (() => undefined),
    markStarted: (heldBy) => markStarted(heldBy),
  })
    .catch((e: Error): BuildOutcome => ({
      kind: 'failed',
      message: failureText(root, e),
    }))
    .then((outcome) => {
      markStarted(null); // settles `started` after an early failure too
      lastOutcomes.set(root, outcome);
      builds.delete(root);
      return outcome;
    });
  const ticket: BuildTicket = { progress, started, done };
  builds.set(root, ticket);
  return ticket;
}

// ---------------------------------------------------------------- search

const cosine = (a: number[], b: number[]) => {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const norm = Math.sqrt(normA) * Math.sqrt(normB);
  return norm === 0 ? 0 : dot / norm;
};

/** The k chunks nearest the query, from currently selected files only. */
export function semanticSearch(input: {
  index: IndexData;
  selection: Selection;
  queryEmbedding: number[];
  k: number;
}): (Chunk & { score: number })[] {
  const current = new Set(input.selection.files.map((f) => f.rel));
  return input.index.chunks
    .filter((chunk) => current.has(chunk.path))
    .map((chunk) => ({
      ...chunk,
      score: cosine(input.queryEmbedding, chunk.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, input.k);
}

export interface TextHit {
  path: string;
  line: number;
  text: string;
  score: number;
}

/**
 * Plain, case-insensitive matches over the selected files: lines holding the
 * whole query rank first, then lines by how many query words they hold. When
 * `signal` aborts, it stops and gives the matches found so far.
 */
export async function textSearch(input: {
  selection: Selection;
  signal?: AbortSignal;
  query: string;
  limit: number;
}): Promise<TextHit[]> {
  const phrase = input.query.trim().toLowerCase();
  const words = [
    ...new Set(phrase.split(/[^a-z0-9_]+/).filter((w) => w.length >= 2)),
  ];
  const hits: TextHit[] = [];
  for (const file of input.selection.files) {
    if (input.signal?.aborted) break;
    const content = await readIfPresent(file.abs);
    if (content === null) continue;
    content.split('\n').forEach((text, i) => {
      const lower = text.toLowerCase();
      const score = lower.includes(phrase)
        ? words.length + 1
        : words.filter((w) => lower.includes(w)).length;
      if (score > 0) {
        const shown = text.trim().slice(0, 200);
        hits.push({ path: file.rel, line: i + 1, text: shown, score });
      }
    });
  }
  return hits
    .sort(
      (a, b) =>
        b.score - a.score || a.path.localeCompare(b.path) || a.line - b.line
    )
    .slice(0, input.limit);
}
