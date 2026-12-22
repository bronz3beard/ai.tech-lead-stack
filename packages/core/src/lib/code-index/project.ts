/**
 * Which folder the code tools work in, which files in it they may see, and
 * which paths read_region and apply_patch may touch. Shared by the code
 * index (code-index.ts), the MCP handlers and scripts/build-index.ts.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

export const INDEX_DIR = '.tls-index';
/** Opt-out list in the project folder, gitignore syntax: tracked files too. */
export const IGNORE_FILE = '.tls-index-ignore';
const GIT_TIMEOUT_MS = 30_000;
/** Never indexed, searched or read, even when git tracks them (any case). */
const SENSITIVE_NAMES = [
  '*.pem',
  '*.key',
  'id_rsa*',
  'id_ed25519*',
  '*.p12',
  '*.pfx',
  '.npmrc',
  '.netrc',
];
/**
 * Name words that mark a secrets file, but only for data and config files
 * (CONFIG_EXTS or no extension): `secret-manager.ts` is ordinary source,
 * `client_secret.json` is not.
 */
const SENSITIVE_WORDS = ['*secret*', '*credential*', 'service-account*'];
const CONFIG_EXTS = new Set([
  '',
  '.json',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.properties',
  '.txt',
  '.xml',
  '.plist',
]);
/** Env templates hold no secrets by convention; read_region may read them. */
const ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);

/** A failure whose message already names the cause and the fix. */
export class CodeIndexError extends Error {}
export class NotGitRepositoryError extends CodeIndexError {}
/** read_region or apply_patch refused a path. */
export class PathRefusedError extends CodeIndexError {}

/**
 * git's environment without the caller's GIT_* variables (GIT_DIR,
 * GIT_WORK_TREE, GIT_INDEX_FILE and the rest would point git at another
 * repository than the folder it runs in) and with stable C-locale messages.
 */
function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('GIT_')) env[key] = value;
  }
  env.LC_ALL = 'C';
  return env;
}

/** Runs git (argv, no shell) in `cwd`; errors name the cause and the fix. */
export async function git(input: {
  cwd: string;
  args: string[];
}): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)('git', input.args, {
      cwd: input.cwd,
      env: gitEnv(),
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 256 * 1024 * 1024,
    });
    return stdout;
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { stderr?: string };
    if (err.code === 'ENOENT') {
      throw new CodeIndexError(
        'git is not installed or not on PATH. The code tools list files with git so they never read ignored files; install git and try again.'
      );
    }
    if (/not a git repository/i.test(err.stderr ?? '')) {
      throw new NotGitRepositoryError(
        `${input.cwd} is not a git repository. The code tools read only files git would show, so ignored secrets and data are never read; run \`git init\` there (with a .gitignore), or open the MCP client in the project's git folder.`
      );
    }
    throw new CodeIndexError(
      `\`git ${input.args[0]}\` failed in ${input.cwd}: ${(err.stderr || err.message).trim()}. Run it there yourself to see why.`
    );
  }
}

export type FolderSource =
  'argument' | 'client root' | 'INIT_CWD' | 'walk-up' | 'cwd';

export interface ChosenFolder {
  folder: string;
  source: FolderSource;
  /** Client roots after the first, which are not used. */
  unusedRoots: string[];
}

/**
 * The folder the client means, in this order: a folder `argument` (the
 * build-index script's), the MCP client's first root, npm's INIT_CWD (the
 * folder the client started the server from), the nearest project above the
 * server's working directory (walk-up), the working directory.
 * discover_stack uses this folder as it is (or its own `root` argument); the
 * other code tools go through resolveProject.
 */
export async function chooseFolder(input: {
  argument?: string;
  clientRoots: () => Promise<string[]>;
  ancestorProject: () => Promise<string | null>;
}): Promise<ChosenFolder> {
  if (input.argument) {
    const folder = path.resolve(input.argument);
    return { folder, source: 'argument', unusedRoots: [] };
  }
  const [first, ...rest] = await input.clientRoots();
  if (first) {
    return {
      folder: path.resolve(first),
      source: 'client root',
      unusedRoots: rest,
    };
  }
  if (process.env.INIT_CWD) {
    const folder = path.resolve(process.env.INIT_CWD);
    return { folder, source: 'INIT_CWD', unusedRoots: [] };
  }
  const above = await input.ancestorProject();
  if (above) {
    return { folder: path.resolve(above), source: 'walk-up', unusedRoots: [] };
  }
  return { folder: process.cwd(), source: 'cwd', unusedRoots: [] };
}

async function realFolder(folder: string, source?: string): Promise<string> {
  const stat = await fs.stat(folder).catch(() => null);
  if (!stat?.isDirectory()) {
    throw new CodeIndexError(
      `the project folder ${folder}${source ? ` (from ${source})` : ''} does not exist. Open the MCP client in the project folder.`
    );
  }
  return fs.realpath(folder);
}

/** The git top-level of `folder`, as a real path (no links). */
export async function gitTopLevel(folder: string): Promise<string> {
  const real = await realFolder(folder);
  const top = await git({ cwd: real, args: ['rev-parse', '--show-toplevel'] });
  return fs.realpath(top.replace(/\n$/, ''));
}

export interface Project {
  /** The folder the tools list, index, read and patch in (a real path). */
  root: string;
  source: FolderSource;
  unusedRoots: string[];
  /** The git top-level holding `root` (a real path), or null. */
  top: string | null;
  /** Why git was not used though it might have been (apply_patch only). */
  note?: string;
}

/**
 * The project the code tools work in. A folder the client named (argument,
 * client root, INIT_CWD) is used as it is, never widened to its git
 * top-level: git scopes the listing to it and `.tls-index` lives in it. A
 * guessed folder (walk-up, cwd) widens to its git top-level. Refused, with
 * the cause and fix: a folder git does not cover (when `requireGit`), a git
 * repository whose top-level is the home folder or the file system root (a
 * stray repository, not a project), and a project that would be the home
 * folder or the file system root. Without `requireGit` (apply_patch) a
 * folder git does not cover, or one where git fails, is the project itself;
 * a git failure is named in `note`.
 */
export async function resolveProject(input: {
  argument?: string;
  clientRoots: () => Promise<string[]>;
  ancestorProject: () => Promise<string | null>;
  requireGit: boolean;
}): Promise<Project> {
  const chosen = await chooseFolder(input);
  const from = `${chosen.folder} (from ${chosen.source})`;
  const folder = await realFolder(chosen.folder, chosen.source);
  const home = await fs.realpath(os.homedir()).catch(() => os.homedir());
  const notAProject = (p: string) =>
    p === home
      ? 'your home folder'
      : p === path.parse(p).root
        ? 'the file system root'
        : null;
  let note = undefined as string | undefined; // set in the catch below
  let top: string | null = await gitTopLevel(folder).catch((e) => {
    if (e instanceof NotGitRepositoryError) return null;
    if (input.requireGit) throw e;
    note = `git could not be used, so the folder itself is the project: ${(e as Error).message}`;
    return null;
  });
  const stray = top ? notAProject(top) : null;
  if (top && stray) {
    if (input.requireGit) {
      throw new NotGitRepositoryError(
        `${from} is only inside a git repository at ${top}, which is ${stray}, not a project. Fix: run \`git init\` (with a .gitignore) in the project folder, or open the MCP client in the project's own git folder.`
      );
    }
    top = null;
  }
  if (!top && input.requireGit) {
    throw new NotGitRepositoryError(
      `${from} is not inside a git repository. The code tools read only files git would show, so ignored secrets and data are never read. Fix: run \`git init\` there (with a .gitignore), or open the MCP client in the project's git folder.`
    );
  }
  const explicit = !['walk-up', 'cwd'].includes(chosen.source);
  const root = explicit || !top ? folder : top;
  const why = notAProject(root);
  if (why) {
    throw new CodeIndexError(
      `${from} resolves to ${root}, which is ${why}; the code tools never index or patch it. Fix: open the MCP client in a project folder.`
    );
  }
  return {
    root,
    source: chosen.source,
    unusedRoots: chosen.unusedRoots,
    top,
    ...(note ? { note } : {}),
  };
}

/**
 * The nearest folder at or above `folder` that holds a `.git` entry, found
 * without running git (for when git cannot run), or null. Stops before the
 * home folder and at the file system root, so a stray repository there is
 * never taken.
 */
export async function nearestRepoFolder(
  folder: string
): Promise<string | null> {
  const home = await fs.realpath(os.homedir()).catch(() => os.homedir());
  for (let dir = folder; ; dir = path.dirname(dir)) {
    if (dir === home || dir === path.parse(dir).root) return null;
    if (await fs.lstat(path.join(dir, '.git')).catch(() => null)) return dir;
  }
}

const splitZ = (out: string) => out.split('\0').filter(Boolean);

const globEscape = (s: string) => s.replace(/[*?[\\]/g, '\\$&');

/**
 * `.tls-index-ignore` lines as git command-line patterns scoped to the
 * project folder. git anchors command-line patterns at the repository
 * top-level, so when the project is a sub-folder (`prefix`, like
 * "apps/web/") each pattern is moved under it the way .gitignore scopes a
 * file in that folder: `/x` and `a/b` become `/<prefix>/x` and
 * `/<prefix>/a/b`; `x` becomes `/<prefix>/**\/x` (any depth below the
 * project, never a folder above it). Blank and `#` lines are dropped.
 */
export function scopePatterns(lines: string[], prefix: string): string[] {
  const base = prefix
    .split('/')
    .filter(Boolean)
    .map((part) => `/${globEscape(part)}`)
    .join('');
  return lines.flatMap((line) => {
    const trimmed = line.replace(/(?<!\\)\s+$/, '');
    if (trimmed === '' || trimmed.startsWith('#')) return [];
    const negated = trimmed.startsWith('!');
    const body = negated ? trimmed.slice(1) : trimmed;
    const anchored =
      body.startsWith('/') || body.replace(/\/+$/, '').includes('/');
    const scoped = anchored
      ? `${base}/${body.replace(/^\//, '')}`
      : `${base}/**/${body}`;
    return [`${negated ? '!' : ''}${scoped}`];
  });
}

/**
 * Files git would show under `root` (tracked, and untracked but not
 * ignored), minus what `root/.tls-index-ignore` lists, tracked or not, with
 * its patterns relative to `root` (also when `root` is a sub-folder of the
 * repository). The opt-out list can only remove files: a `!` line re-includes
 * only what an earlier line of it left out, never a file git ignores.
 * `paths` narrows the listing. An opt-out list that is not a
 * regular file is refused rather than skipped, so its patterns are never
 * silently lost.
 */
export async function listVisible(
  root: string,
  paths: string[] = []
): Promise<string[]> {
  const spec =
    paths.length > 0 ? ['--', ...paths.map((p) => `:(literal)${p}`)] : [];
  const ignoreFile = path.join(root, IGNORE_FILE);
  const info = await fs.lstat(ignoreFile).catch(() => null);
  if (info && !info.isFile()) {
    throw new CodeIndexError(
      `${ignoreFile} is ${info.isSymbolicLink() ? 'a symbolic link' : 'not a regular file'}, so its opt-out patterns cannot be applied safely. Fix: replace it with a regular file.`
    );
  }
  const listed = [
    ...new Set(
      splitZ(
        await git({
          cwd: root,
          args: ['ls-files', '-co', '--exclude-standard', '-z', ...spec],
        })
      )
    ),
  ];
  const exclude = info
    ? scopePatterns(
        (await fs.readFile(ignoreFile, 'utf8')).split(/\r?\n/),
        (
          await git({ cwd: root, args: ['rev-parse', '--show-prefix'] })
        ).replace(/\n$/, '')
      ).map((pattern) => `--exclude=${pattern}`)
    : [];
  if (exclude.length === 0) return listed;
  // The opt-out list only ever removes files from `listed`. git checks
  // command-line patterns before .gitignore, so a `!` line could bring a
  // git-ignored file into this second listing; it only decides which files
  // of `listed` stay. Exclude patterns only filter untracked files; -c -i
  // lists the tracked files they match.
  const kept = new Set(
    splitZ(
      await git({
        cwd: root,
        args: [
          'ls-files',
          '-co',
          '--exclude-standard',
          ...exclude,
          '-z',
          ...spec,
        ],
      })
    )
  );
  const trackedOut = new Set(
    splitZ(
      await git({
        cwd: root,
        args: ['ls-files', '-ci', ...exclude, '-z', ...spec],
      })
    )
  );
  return listed.filter((rel) => kept.has(rel) && !trackedOut.has(rel));
}

/** Why read_region and apply_patch never touch `rel`, or null (any case). */
export function protectedReason(rel: string): string | null {
  const parts = rel.toLowerCase().split(/[\\/]/);
  if (parts.includes('.git')) {
    return 'git internals (.git) are never read or written';
  }
  if (parts.includes(INDEX_DIR)) {
    return `the code index folder (${INDEX_DIR}) is managed by the tools`;
  }
  if (parts[parts.length - 1].startsWith('.env')) {
    return 'environment files (.env*) can hold secrets';
  }
  return null;
}

/**
 * Why `rel` is never indexed, searched or read, or null (any case). Env
 * templates (.env.example, .env.sample, .env.template) are allowed here;
 * apply_patch still refuses every `.env*` (protectedReason).
 */
export function sensitiveReason(rel: string): string | null {
  const base = path.basename(rel).toLowerCase();
  const name = SENSITIVE_NAMES.find((glob) => path.matchesGlob(base, glob));
  if (name) return `files named like ${name} can hold keys or credentials`;
  const word = SENSITIVE_WORDS.find((glob) => path.matchesGlob(base, glob));
  if (word && CONFIG_EXTS.has(path.extname(base))) {
    return `data or config files named like ${word} can hold keys or credentials`;
  }
  if (ENV_TEMPLATES.has(base) && !protectedReason(path.dirname(rel))) {
    return null;
  }
  return protectedReason(rel);
}

const refuse = (filePath: string, why: string) =>
  new PathRefusedError(`refused ${filePath}: ${why}`);

/**
 * `filePath` resolved inside `root` with every link followed (for a file
 * that does not exist yet, its nearest existing folder), or a refusal when
 * the result is outside `root`, passes through a file, or passes through a
 * link to a missing target.
 */
async function resolveInside(
  root: string,
  filePath: string
): Promise<{ full: string; rel: string }> {
  const asked = path.resolve(root, filePath);
  let existing = asked;
  const missing: string[] = [];
  let real: string | null = null;
  while (real === null) {
    try {
      real = await fs.realpath(existing);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOTDIR') {
        throw refuse(filePath, 'a part of the path is a file, not a folder.');
      }
      const parent = path.dirname(existing);
      if (code !== 'ENOENT' || parent === existing) throw e;
      if ((await fs.lstat(existing).catch(() => null))?.isSymbolicLink()) {
        throw refuse(
          filePath,
          `${path.relative(root, existing) || existing} is a symbolic link to a missing target.`
        );
      }
      missing.unshift(path.basename(existing));
      existing = parent;
    }
  }
  const full = path.join(real, ...missing);
  const rel = path.relative(root, full);
  if (
    rel === '' ||
    rel === '..' ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel)
  ) {
    throw refuse(
      filePath,
      `it is outside the project ${root} (after following links). Only files inside the project can be read or patched.`
    );
  }
  return { full, rel };
}

export interface FileTarget {
  full: string;
  rel: string;
}

/**
 * A file read_region may read: inside `root` (the resolved project), not
 * protected or sensitive, and one git would show that `.tls-index-ignore`
 * does not list (the code index's own selection).
 */
export async function resolveReadTarget(input: {
  root: string;
  filePath: string;
}): Promise<FileTarget> {
  const { full, rel } = await resolveInside(input.root, input.filePath);
  const why = sensitiveReason(rel);
  if (why) throw refuse(rel, `${why}.`);
  if (!(await listVisible(input.root, [rel])).includes(rel)) {
    throw refuse(
      rel,
      `git ignores it, ${IGNORE_FILE} lists it, or it is not a file. The code tools read only files git would show.`
    );
  }
  return { full, rel };
}

/**
 * A file apply_patch may write: inside `root` (the resolved project), not
 * protected, and not a symbolic link.
 */
export async function resolveWriteTarget(input: {
  root: string;
  filePath: string;
}): Promise<FileTarget> {
  const { full, rel } = await resolveInside(input.root, input.filePath);
  const why = protectedReason(rel);
  if (why) throw refuse(rel, `${why}.`);
  const asked = await fs
    .lstat(path.resolve(input.root, input.filePath))
    .catch(() => null);
  if (asked?.isSymbolicLink()) {
    throw refuse(
      input.filePath,
      "it is a symbolic link. Patch the file it points to by that file's own path."
    );
  }
  return { full, rel };
}
