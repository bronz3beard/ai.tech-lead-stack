/**
 * Everything `tech-lead-stack continuity` reads from git and the file system.
 *
 * Git is read-only here, by construction: every call goes through `makeGit`,
 * which refuses any subcommand outside READ_ONLY_GIT before running it. This
 * module never stages, commits, fetches, pulls or pushes; moving a record
 * between machines is the human's push (docs/handovers.md).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { type CodeState, PROJECT_KEY_PATTERN } from './continuity-record.js';

/** Exit codes shared by the continuity CLI. */
export const EXIT = {
  ok: 0,
  failed: 1,
  usage: 2,
  stale: 3,
  conflict: 4,
  discrepancy: 5,
} as const;

export class ContinuityError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = EXIT.failed
  ) {
    super(message);
  }
}

export type GitExec = (input: { args: string[]; cwd: string }) => {
  status: number;
  stdout: Buffer;
};
export type Git = (
  cwd: string,
  args: string[]
) => { status: number; stdout: Buffer };

/** Subcommands allowed, each with a check on its arguments. */
const READ_ONLY_GIT: Record<string, (rest: string[]) => boolean> = {
  'rev-parse': () => true,
  'rev-list': () => true,
  status: () => true,
  log: () => true,
  'ls-files': () => true,
  'merge-base': () => true,
  diff: (rest) => !rest.some((a) => a.startsWith('--output')),
  'cat-file': (rest) => rest[0] === '-e',
  remote: (rest) => rest[0] === 'get-url',
  worktree: (rest) => rest[0] === 'list',
};

export function assertReadOnlyGit(args: string[]): void {
  const [sub, ...rest] = args;
  const check = sub === undefined ? undefined : READ_ONLY_GIT[sub];
  if (!check || !check(rest)) {
    throw new ContinuityError(
      `refused "git ${args.join(' ')}": continuity runs read-only git only`
    );
  }
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish']);

/**
 * `evidence` runs a check command. Harness rules usually match the start of a
 * command line (`git push`), so a push hidden behind `continuity evidence --`
 * would slip past them. This refuses the obvious cases: git that changes
 * anything, the GitHub CLI, anything that pushes or publishes, and shell
 * one-liners whose contents cannot be checked. It is a guard against mistakes,
 * not a sandbox: the command still runs with the caller's own permissions.
 */
export function assertEvidenceCommand(argv: string[]): void {
  const refuse = (why: string): never => {
    throw new ContinuityError(
      `refused evidence command "${argv.join(' ')}": ${why}. Evidence is the project's own check, such as its test or lint command.`,
      EXIT.usage
    );
  };
  const words =
    argv[0] && path.basename(argv[0]) === 'rtk' ? argv.slice(1) : argv;
  const command = words[0] ? path.basename(words[0]) : '';
  if (command === 'git') {
    try {
      assertReadOnlyGit(words.slice(1));
    } catch {
      refuse('git that changes the repository is not a check');
    }
  }
  if (command === 'gh') refuse('the GitHub CLI acts on GitHub');
  if (words.some((word) => word === 'push' || word === 'publish'))
    refuse('it pushes or publishes');
  if (SHELLS.has(command) && words.includes('-c'))
    refuse('a shell one-liner cannot be checked; run the script file instead');
}

export const defaultGitExec: GitExec = ({ args, cwd }) => {
  // --no-optional-locks: even `status` must not take the index lock.
  const result = spawnSync('git', ['--no-optional-locks', ...args], {
    cwd,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error)
    throw new ContinuityError(`git failed to start: ${result.error.message}`);
  return { status: result.status ?? 1, stdout: result.stdout };
};

export function makeGit(exec: GitExec): Git {
  return (cwd, args) => {
    assertReadOnlyGit(args);
    return exec({ args, cwd });
  };
}

function gitText(git: Git, cwd: string, args: string[]): string | null {
  const result = git(cwd, args);
  return result.status === 0 ? result.stdout.toString('utf8').trim() : null;
}

const sha256 = (data: Buffer | string) =>
  createHash('sha256').update(data).digest('hex');

export function projectRoot(git: Git, cwd: string): string {
  const root = gitText(git, cwd, ['rev-parse', '--show-toplevel']);
  if (!root) {
    throw new ContinuityError("run this inside the project's git repository");
  }
  return fs.realpathSync(root);
}

function untrackedFiles(git: Git, root: string): string[] {
  const out = git(root, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
  ]).stdout;
  return out.toString('utf8').split('\0').filter(Boolean).sort();
}

/**
 * Where the code is: commit, branch, and a fingerprint of every uncommitted
 * change (tracked diff plus untracked files), so evidence can be tied to the
 * exact code it ran on.
 */
export function readCodeState(git: Git, root: string): CodeState {
  const commit = gitText(git, root, ['rev-parse', '--verify', 'HEAD']);
  if (!commit)
    throw new ContinuityError('the project repository has no commits yet');
  const branch = gitText(git, root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const diff = git(root, ['diff', 'HEAD', '--binary']).stdout;
  const untracked = untrackedFiles(git, root);
  const hash = createHash('sha256').update(diff);
  for (const file of untracked) {
    const full = path.join(root, file);
    const content = fs.statSync(full).isFile()
      ? fs.readFileSync(full)
      : Buffer.alloc(0);
    hash.update(`\0${file}\0${sha256(content)}`);
  }
  return {
    branch: branch && branch !== 'HEAD' ? branch : null,
    commit,
    fingerprint: hash.digest('hex'),
    dirty: diff.length > 0 || untracked.length > 0,
  };
}

/** Removes credentials from an https remote (https://user:token@host/...). */
export function sanitizeRemote(url: string): string {
  return url.trim().replace(/^(https?:\/\/)[^@/]+@/i, '$1');
}

/** `owner/repo` from a remote URL, or null when it cannot be read. */
export function projectKeyFromRemote(url: string): string | null {
  const segments = sanitizeRemote(url)
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
    .split(/[/:]/)
    .filter(Boolean);
  if (segments.length < 2) return null;
  const key = segments.slice(-2).join('/');
  return PROJECT_KEY_PATTERN.test(key) ? key : null;
}

export interface Snapshot {
  root: string;
  code: CodeState;
  remote: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  staged: string[];
  unstaged: string[];
  untracked: string[];
  worktrees: { path: string; branch: string | null }[];
}

function parseStatus(raw: Buffer) {
  const staged: string[] = [];
  const unstaged: string[] = [];
  const entries = raw.toString('utf8').split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.length < 4 || entry.startsWith('??')) continue;
    const [x, y, file] = [entry[0], entry[1], entry.slice(3)];
    if (x !== ' ') staged.push(file);
    if (y !== ' ') unstaged.push(file);
    if (x === 'R' || x === 'C') i++; // the next entry is the source path
  }
  return { staged, unstaged };
}

function parseWorktrees(raw: string): Snapshot['worktrees'] {
  return raw
    .split('\n\n')
    .map((block) => {
      const lines = block.split('\n');
      const wt = lines.find((l) => l.startsWith('worktree '))?.slice(9);
      const branch =
        lines.find((l) => l.startsWith('branch '))?.slice(7) ?? null;
      return wt
        ? { path: wt, branch: branch?.replace(/^refs\/heads\//, '') ?? null }
        : null;
    })
    .filter((w): w is Snapshot['worktrees'][number] => w !== null);
}

export function readSnapshot(git: Git, root: string): Snapshot {
  const remote = gitText(git, root, ['remote', 'get-url', 'origin']);
  const upstream = gitText(git, root, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    '@{u}',
  ]);
  const counts = upstream
    ? gitText(git, root, [
        'rev-list',
        '--left-right',
        '--count',
        `HEAD...${upstream}`,
      ])
    : null;
  const [ahead, behind] = counts
    ? counts.split(/\s+/).map(Number)
    : [null, null];
  const { staged, unstaged } = parseStatus(
    git(root, ['status', '--porcelain=v1', '-z']).stdout
  );
  return {
    root,
    code: readCodeState(git, root),
    remote: remote ? sanitizeRemote(remote) : null,
    upstream,
    ahead,
    behind,
    staged,
    unstaged,
    untracked: untrackedFiles(git, root),
    worktrees: parseWorktrees(
      gitText(git, root, ['worktree', 'list', '--porcelain']) ?? ''
    ),
  };
}

export function commitExists(
  git: Git,
  input: { root: string; commit: string }
): boolean {
  return (
    git(input.root, ['cat-file', '-e', `${input.commit}^{commit}`]).status === 0
  );
}

export function isAncestor(
  git: Git,
  input: { root: string; ancestor: string; descendant: string }
): boolean {
  const { status } = git(input.root, [
    'merge-base',
    '--is-ancestor',
    input.ancestor,
    input.descendant,
  ]);
  if (status > 1) throw new ContinuityError('git merge-base failed');
  return status === 0;
}

const PATH_RULES: { rule: string; test: (base: string) => boolean }[] = [
  {
    rule: 'env-file',
    test: (b) =>
      /^\.env(\..+)?$/.test(b) && !/\.(example|sample|template)$/.test(b),
  },
  {
    rule: 'key-file',
    test: (b) =>
      /\.(pem|key|p12|pfx|jks|keystore)$/i.test(b) ||
      /^id_(rsa|dsa|ecdsa|ed25519)$/.test(b),
  },
  {
    rule: 'credentials-file',
    test: (b) =>
      /^(credentials|secrets?)(\..+)?$/i.test(b) ||
      /^\.(npmrc|netrc|pypirc)$/.test(b),
  },
  { rule: 'local-database', test: (b) => /\.(sqlite3?|db)$/i.test(b) },
];

/** Earlier rules win, so one line gets the most specific name. */
const CONTENT_RULES: { rule: string; pattern: RegExp }[] = [
  { rule: 'private-key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { rule: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    rule: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/,
  },
  { rule: 'anthropic-key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { rule: 'openai-key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  { rule: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}/ },
  { rule: 'slack-token', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { rule: 'clickup-token', pattern: /\bpk_[0-9]+_[A-Z0-9]{20,}/ },
  {
    rule: 'url-with-password',
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/i,
  },
  {
    rule: 'assigned-secret',
    pattern:
      /\b(?:password|passwd|secret|token|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i,
  },
];

export interface Finding {
  path: string;
  rule: string;
  line: number | null;
}

/** Secret-looking lines in a text. Reports rule and line, never the value. */
export function findSecrets(content: string): { rule: string; line: number }[] {
  const found: { rule: string; line: number }[] = [];
  content.split('\n').forEach((text, index) => {
    const hit = CONTENT_RULES.find((r) => r.pattern.test(text));
    if (hit) found.push({ rule: hit.rule, line: index + 1 });
  });
  return found;
}

const MAX_SCAN_BYTES = 1024 * 1024;

/** Files that must not leave the machine, by name and by content. */
export function scanFiles(input: { root: string; files: string[] }): Finding[] {
  const findings: Finding[] = [];
  for (const file of [...new Set(input.files)].sort()) {
    const pathRule = PATH_RULES.find((r) => r.test(path.basename(file)));
    if (pathRule)
      findings.push({ path: file, rule: pathRule.rule, line: null });
    const full = path.join(input.root, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    if (fs.statSync(full).size > MAX_SCAN_BYTES) continue;
    const content = fs.readFileSync(full);
    if (content.subarray(0, 8000).includes(0)) continue; // binary
    for (const hit of findSecrets(content.toString('utf8'))) {
      findings.push({ path: file, rule: hit.rule, line: hit.line });
    }
  }
  return findings;
}

/** Project instruction and governance files, by hash: references, never content. */
const INSTRUCTION_FILES = [
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  '.cursorrules',
  '.github/copilot-instructions.md',
  '.claude/settings.json',
];
const INSTRUCTION_DIRS: { dir: string; ext: string }[] = [
  { dir: '.ai/policies', ext: '.md' },
  { dir: '.ai/hooks', ext: '.json' },
];

export function readInstructionRefs(
  root: string
): { path: string; sha256: string }[] {
  const files = INSTRUCTION_FILES.filter((f) =>
    fs.existsSync(path.join(root, f))
  );
  for (const { dir, ext } of INSTRUCTION_DIRS) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full)) {
      if (name.endsWith(ext)) files.push(`${dir}/${name}`);
    }
  }
  return files
    .filter((f) => fs.statSync(path.join(root, f)).isFile())
    .sort()
    .map((f) => ({
      path: f,
      sha256: sha256(fs.readFileSync(path.join(root, f))),
    }));
}

const isInside = (child: string, parent: string) =>
  child === parent || child.startsWith(parent + path.sep);

/**
 * The handover store: a separate git repository (your private handover repo),
 * never the project itself and never anything under a `.ai` folder, which
 * install.sh links to the shared toolbox.
 */
/**
 * How many commits the store clone is behind its upstream, as of its last
 * fetch (no network). Null when it has no upstream.
 */
export function storeBehind(
  git: Git,
  store: string
): { upstream: string; behind: number } | null {
  const upstream = gitText(git, store, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    '@{u}',
  ]);
  if (!upstream) return null;
  const count = gitText(git, store, [
    'rev-list',
    '--count',
    `HEAD..${upstream}`,
  ]);
  return count === null ? null : { upstream, behind: Number(count) };
}

export function resolveStore(
  git: Git,
  input: { storeDir: string; projectRoot: string }
): string {
  if (!path.isAbsolute(input.storeDir)) {
    throw new ContinuityError('the handover store must be an absolute path');
  }
  if (!fs.existsSync(input.storeDir)) {
    throw new ContinuityError(
      `the handover store ${input.storeDir} does not exist: clone your handover repository there first`
    );
  }
  const real = fs.realpathSync(input.storeDir);
  const top = gitText(git, real, ['rev-parse', '--show-toplevel']);
  if (!top || fs.realpathSync(top) !== real) {
    throw new ContinuityError(
      `the handover store ${real} must be the top folder of its own git repository`
    );
  }
  if (isInside(real, input.projectRoot) || isInside(input.projectRoot, real)) {
    throw new ContinuityError(
      'the handover store must be a separate repository, outside the project'
    );
  }
  if (real.split(path.sep).includes('.ai')) {
    throw new ContinuityError(
      'the handover store must not live under a .ai folder'
    );
  }
  return real;
}

export function fileSha256(file: string): string {
  return sha256(fs.readFileSync(file));
}

export { sha256 as sha256Of };
