/**
 * The read guard: an editor's pre-tool hook that refuses a read of a
 * tech-lead-stack skill from anywhere but the server, with the reason "Use
 * get_skills". `init` installs it per editor (packages/core/src/install/
 * editors/) from its fixed home, ~/.tech-lead-stack/hooks/read-guard.mjs.
 *
 *   node read-guard.mjs --editor <id>      (the hook's JSON on stdin)
 *
 * It refuses a skill source under the toolbox install, any `skills.pack`, an
 * older npm copy of the toolbox, a file whose first 600 bytes hold a
 * `# tls-guard:` line, a URL of a toolbox source, and a shell command that
 * names any of these. It never refuses a project's own `.ai/skills`, and it
 * allows everything when the working folder is inside a toolbox repo, so
 * maintainers can edit skills. A path or command it does not recognise is
 * allowed; only stdin that is not valid JSON is refused. Node only: it is
 * copied out of the package with toolbox-sources.json, so it imports nothing
 * else. The path rules also live in src/lib/skills/skill-source-paths.ts; one
 * fixture (src/lib/skills/__tests__/fixtures/skill-source-paths.json) tests
 * both.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REASON =
  'Use get_skills: a tech-lead-stack skill is loaded with the MCP tool get_skills, never read from a file.';
const SKILL_FOLDERS = ['skills', 'pm-skills', 'hr-skills'];
const OLD_NPM_COPY =
  /node_modules\/(@zenithfoundry\/)?tech-lead-stack\/\.ai(\/|$)/;
const WORKSPACE = 'tech-lead-stack-workspace';

const posixOf = (file) => file.split(path.sep).join('/');

/** `file` relative to the install, as a posix path, or null when outside it. */
function inInstall(file, install) {
  if (!install) return null;
  const rel = posixOf(path.relative(install, file));
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

/** Why `file` (absolute) is refused by its path alone, or null. */
export function refusedPath(file, install) {
  const posix = posixOf(file);
  // Any case: a Mac's or a Windows disk finds SKILLS.PACK as the same file.
  if (path.basename(posix).toLowerCase() === 'skills.pack')
    return 'the skill pack';
  if (OLD_NPM_COPY.test(posix)) return 'an older npm copy of the toolbox';
  const rel = inInstall(file, install);
  const inSkills = SKILL_FOLDERS.some(
    (folder) => rel === `.ai/${folder}` || rel?.startsWith(`.ai/${folder}/`)
  );
  return inSkills ? 'a skill source in the toolbox install' : null;
}

/** Why a search rooted at `dir` is refused: it would list the skill sources. */
export function refusedSearchRoot(dir, install) {
  const rel = inInstall(dir, install);
  return rel === '' || rel === '.ai'
    ? 'a search over the skill sources in the toolbox install'
    : refusedPath(dir, install);
}

/** The clone the toolbox is installed from, or null (npm, or no install). */
function installRoot() {
  try {
    const record = path.join(os.homedir(), '.tech-lead-stack/installed.json');
    const { source } = JSON.parse(fs.readFileSync(record, 'utf8'));
    return source?.kind === 'clone' ? source.root : null;
  } catch {
    return null;
  }
}

// A toolbox repo has these beside its package.json. The name alone is not
// enough: one line in a project's package.json would switch the guard off.
const REPO_FOLDERS = ['.ai/skills', '.agents/workflows'];

/** The working folder is inside a toolbox repo: a maintainer's checkout. */
function inToolboxRepo(cwd) {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    try {
      const pkg = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
      const whole = REPO_FOLDERS.every((f) => fs.existsSync(path.join(dir, f)));
      if (JSON.parse(pkg).name === WORKSPACE && whole) return true;
    } catch {
      // no package.json here, or not JSON: look further up
    }
    if (dir === path.dirname(dir)) return false;
  }
}

/** The first 600 bytes of a file hold a guard line (a clone made anywhere). */
function hasGuardHead(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(600);
    const read = fs.readSync(fd, head, 0, 600, 0);
    return /^# tls-guard:/m.test(head.toString('utf8', 0, read));
  } catch {
    return false; // not there, a folder, or unreadable: nothing to guard
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** A path-like value as a real absolute path; a glob counts as the folder its first wildcard is in. */
function resolved(value, cwd) {
  const wild = value.search(/[*?[{]/);
  const whole =
    wild < 0 ? value : value.slice(0, value.lastIndexOf('/', wild) + 1);
  const literal = (whole || '.').replace(/^~(?=\/|$)/, os.homedir());
  const file = path.resolve(cwd, literal);
  try {
    return fs.realpathSync(file); // a project's link into the install counts
  } catch {
    return file; // not there: judged by its name
  }
}

const GUARD_HEAD = 'a file that starts with a tls-guard line';

/** Why reading the file `value` names is refused, or null. */
function refusedFile(value, { cwd, install }) {
  if (typeof value !== 'string' || value === '') return null;
  const file = resolved(value, cwd);
  return refusedPath(file, install) ?? (hasGuardHead(file) ? GUARD_HEAD : null);
}

/** Why a search under the folder or glob `value` is refused, or null. */
function refusedSearch(value, { cwd, install }) {
  if (typeof value !== 'string' || value === '') return null;
  const dir = resolved(value, cwd);
  return (
    refusedSearchRoot(dir, install) ?? (hasGuardHead(dir) ? GUARD_HEAD : null)
  );
}

/** The repositories and npm packages the toolbox is published as. */
function toolboxSources() {
  try {
    const file = fileURLToPath(
      new URL('toolbox-sources.json', import.meta.url)
    );
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { repos: [], packages: [] };
  }
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `name` as a whole word of a path, a URL or a command. */
const names = (text, name) =>
  new RegExp(
    `(^|[\\s/:"'=(])${escaped(name)}(\\.git)?($|[\\s/"'#?@;&|()<>\`])`,
    'i'
  ).test(text);

const GITHUB =
  /^(raw\.githubusercontent|github|api\.github|codeload\.github)\.com$/;
const NPM = /^(registry\.npmjs\.org|unpkg\.com|cdn\.jsdelivr\.net)$/;
const SOURCE_PATH =
  /\/\.ai\/(skills|pm-skills|hr-skills)(\/|$)|\/\.agents(\/|$)|\/contents\/\.ai|\/(archive|zipball|tarball)(\/|$)/;

/** Why fetching `value` is refused: it is a toolbox source on GitHub or npm. */
export function refusedUrl(value, sources = toolboxSources()) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const where = decodeURIComponent(url.pathname);
  if (GITHUB.test(url.hostname)) {
    const listed = sources.repos.some((repo) => names(where, repo));
    const whole =
      url.hostname.startsWith('codeload.') || SOURCE_PATH.test(where);
    return listed && whole ? 'a toolbox source on GitHub' : null;
  }
  if (!NPM.test(url.hostname)) return null;
  return sources.packages.some((name) => names(where, name))
    ? 'the toolbox package on npm'
    : null;
}

const GIT_FETCH =
  /\bgit\b.*\b(clone|fetch|archive|submodule)\b|\bgh\s+(repo\s+clone|api)\b/;
const MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];
const DOWNLOADS = ['pack', 'view', 'show', 'info', 'install', 'i', 'add'];
const JUMPS = ['cd', 'pushd', '-C']; // -C (git, tar, make) holds for its own part only
// Tools that read a whole folder: their path words are judged as search roots.
const RECURSIVE = [
  'grep',
  'rg',
  'ag',
  'find',
  'fd',
  'tar',
  'zip',
  'cp',
  'rsync',
];
// The pack by name, or by the start of its name before a wildcard.
const PACK = /skills\.p(ack(?![\w.])|[ack]{0,3}[*?[])/i;
// A variable or a command substitution, then a path into a skill folder:
// where it leads cannot be read from the text, so it is refused.
const INDIRECT =
  /(\$\([^)]*\)|`[^`]*`|\$\{?\w+\}?)[^\s;|&]*\.ai\/(skills|pm-skills|hr-skills)/;
const LIMIT = 8192; // the patterns below read no more of one command than this

/** The words are a package manager's download of the toolbox: `npm pack <it>`. */
function downloadsToolbox(words, { packages, repos }) {
  const verb = words.findIndex(
    (word, i) =>
      DOWNLOADS.includes(word) &&
      words.slice(0, i).some((before) => MANAGERS.includes(before))
  );
  if (verb < 0) return false;
  const named = (arg) =>
    packages.some((name) => arg === name || arg.startsWith(`${name}@`)) ||
    repos.some((repo) => names(arg, repo));
  return words.slice(verb + 1).some(named);
}

/** Why running the shell command `command` is refused, or null. Best effort, by its text. */
export function refusedCommand(command, at) {
  const { cwd, install, sources = toolboxSources() } = at;
  if (typeof command !== 'string') return null;
  const rest = command.slice(LIMIT);
  if (
    /\.ai\/|skills\.p/.test(rest) ||
    sources.packages.some((n) => rest.includes(n))
  )
    return 'a very long command that names a skill source';
  // Without quotes and backslashes, so a name split by them is whole again.
  const text = command.slice(0, LIMIT).replace(/['"\\]/g, '');
  if (PACK.test(text)) return 'the skill pack';
  if (INDIRECT.test(text)) return 'a skill folder named through a variable';
  // A download is judged inside one part of the command, so `npm install &&
  // npx tech-lead-stack init` is two harmless parts.
  let dir = cwd; // where a relative path starts: `cd` and `pushd` move it
  for (const part of text.split(/[;&|\n]+/)) {
    const partWords = part.split(/[\s()<>`=]+/).filter(Boolean);
    const wide = partWords.some((w) => RECURSIVE.includes(w));
    const url = partWords
      .map((w) => (/^https?:\/\//.test(w) ? refusedUrl(w, sources) : null))
      .find(Boolean);
    if (url) return url;
    if (GIT_FETCH.test(part) && sources.repos.some((r) => names(part, r)))
      return 'a download of the toolbox repository';
    if (downloadsToolbox(partWords, sources))
      return 'a download of the toolbox package';
    const jump = partWords.findIndex((w) => JUMPS.includes(w));
    const base = jump < 0 ? dir : resolved(partWords[jump + 1] ?? '.', dir);
    for (const word of partWords) {
      if (!/[/.~*]/.test(word) || /^https?:/.test(word)) continue;
      const name = word.replace(/^[\w./-]*:(?!\/)/, ''); // HEAD:path
      const file = resolved(name, base);
      const guarded =
        /\/\.ai\/.*\.md$/.test(posixOf(file)) && hasGuardHead(file);
      const why =
        refusedPath(file, install) ??
        (guarded ? GUARD_HEAD : null) ??
        (wide || /[*?[{]/.test(name) ? refusedSearchRoot(file, install) : null);
      if (why) return why;
    }
    if (jump >= 0 && partWords[jump] !== '-C') dir = base;
  }
  return null;
}

/** The values of an object, or none: MCP arguments can be anything. */
const URLS = /https?:\/\/[^\s"'<>)]+/g;
const valuesOf = (v) => (v && typeof v === 'object' ? Object.values(v) : []);

/** Per editor: what to check in its hook input, and its answers on stdout. */
const EDITORS = {
  'claude-code': {
    checks: ({ tool_name: tool, tool_input: t = {} }) => ({
      files: [t.file_path],
      searches: tool === 'Glob' ? [t.path, t.pattern] : [t.path],
      urls: [t.url],
      commands: [t.command],
    }),
    deny: (reason) => ({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  },
  // preToolUse sends tool_name and tool_input (the field a Read names its file
  // in is not documented, so each likely one is checked); beforeShellExecution
  // sends `command`. Cursor blocks on empty output, so an allow is printed.
  cursor: {
    checks: ({ tool_input: t = {}, command }) => ({
      files: [t.file_path, t.path, t.target_file],
      searches: [],
      urls: [t.url],
      commands: [t.command, command],
    }),
    deny: (reason) => ({
      permission: 'deny',
      user_message: reason,
      agent_message: reason,
    }),
    allow: { permission: 'allow' },
  },
  // PreToolUse sends `toolCall: { name, args }`. The argument names differ by
  // tool and few are documented, so every text value (and those inside
  // `Arguments`, an MCP call's own) is checked as a file, a search root and a
  // URL; a command with a `Cwd` is judged as run from there. A refusal must
  // exit 0 with deny JSON: any other exit lets the call through.
  antigravity: {
    checks: ({ toolCall: { args: a = {} } = {} }) => {
      const shell = typeof a.CommandLine === 'string';
      const all = [...valuesOf(a), ...valuesOf(a.Arguments)]
        .filter((v) => typeof v === 'string' && v !== a.CommandLine)
        .map((v) => v.replace(/^file:\/\//, ''));
      const from = shell && typeof a.Cwd === 'string' ? `cd ${a.Cwd} && ` : '';
      return {
        files: all,
        searches: shell ? [] : all,
        urls: all,
        commands: [shell ? from + a.CommandLine : null],
      };
    },
    deny: (reason) => ({ decision: 'deny', reason }),
    allow: {},
  },
  // BeforeTool sends tool_name and tool_input, with the argument names of
  // geminicli.com/docs/reference/tools: file_path, include (a list), dir_path
  // (a folder to search, or where the shell runs), pattern, and for web_fetch
  // a prompt that holds the URLs. Another MCP server's tool (mcp_…) is checked
  // by its values, as files.
  gemini: {
    checks: ({ tool_name: tool = '', tool_input: t = {} }) => {
      const dir = typeof t.dir_path === 'string' ? t.dir_path : '';
      const shell = typeof t.command === 'string';
      const glob = tool === 'glob' && typeof t.pattern === 'string';
      const others = tool.startsWith('mcp_') ? valuesOf(t) : [];
      return {
        files: [t.file_path, ...valuesOf(t.include), ...others],
        searches: shell
          ? []
          : [dir, glob && path.join(dir, t.pattern), ...valuesOf(t.include)],
        urls: [t.url, ...(String(t.prompt ?? '').match(URLS) ?? [])],
        commands: [shell && dir ? `cd ${dir} && ${t.command}` : t.command],
      };
    },
    deny: (reason) => ({ decision: 'deny', reason }),
    allow: { decision: 'allow' },
  },
};
// Codex sends a Bash call as Claude Code does, and takes the same answer.
EDITORS.codex = EDITORS['claude-code'];

/** The refusal reason for one hook input, or null to allow it. */
export function decide(input, editor, install = installRoot()) {
  const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();
  if (inToolboxRepo(cwd)) return null;
  const at = { cwd, install };
  const { files, searches, urls, commands } = editor.checks(input);
  const why =
    files.map((v) => refusedFile(v, at)).find(Boolean) ??
    searches.map((v) => refusedSearch(v, at)).find(Boolean) ??
    urls
      .map((v) => (typeof v === 'string' ? refusedUrl(v) : null))
      .find(Boolean) ??
    commands.map((v) => refusedCommand(v, at)).find(Boolean);
  return why ? `${REASON} (Refused: ${why}.)` : null;
}

function main() {
  const editor = EDITORS[process.argv[process.argv.indexOf('--editor') + 1]];
  if (!editor) {
    const known = Object.keys(EDITORS).join(', ');
    console.error(`read-guard: --editor must be one of: ${known}`);
    process.exit(2);
  }
  // Both failures refuse: a guard that lets a call through when it cannot
  // read or check it guards nothing.
  let reason = `${REASON} (The hook input could not be read.)`;
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    reason = `${REASON} (The guard could not check this call.)`;
    reason = decide(input, editor);
  } catch {
    // `reason` says which step failed
  }
  const answer = reason ? editor.deny(reason) : editor.allow;
  if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
}

const self = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(self)
)
  main();
