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
  if (path.basename(posix) === 'skills.pack') return 'the skill pack';
  if (OLD_NPM_COPY.test(posix)) return 'an older npm copy of the toolbox';
  const rel = inInstall(file, install);
  const inSkills = SKILL_FOLDERS.some(
    (folder) => rel === `.ai/${folder}` || rel?.startsWith(`.ai/${folder}/`)
  );
  return inSkills ? 'a skill source in the toolbox install' : null;
}

/** A path-like value as a real absolute path; a glob counts up to its first wildcard. */
function resolved(value, cwd) {
  const literal = value.split(/[*?[{]/)[0].replace(/^~(?=\/|$)/, os.homedir());
  return path.resolve(cwd, literal);
}

/** Why reading the file `value` names is refused, or null. */
function refusedFile(value, { cwd, install }) {
  if (typeof value !== 'string' || value === '') return null;
  return refusedPath(resolved(value, cwd), install);
}

/** Per editor: what to check in its hook input, and its refusal on stdout. */
const EDITORS = {
  'claude-code': {
    checks: ({ tool_input: t = {} }) => ({
      files: [t.file_path],
    }),
    deny: (reason) => ({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  },
};

/** The refusal reason for one hook input, or null to allow it. */
export function decide(input, editor, install = null) {
  const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();
  const at = { cwd, install };
  const { files } = editor.checks(input);
  const why = files.map((v) => refusedFile(v, at)).find(Boolean);
  return why ? `${REASON} (Refused: ${why}.)` : null;
}

function main() {
  const editor = EDITORS[process.argv[process.argv.indexOf('--editor') + 1]];
  const reason = decide(JSON.parse(fs.readFileSync(0, 'utf8')), editor);
  if (reason) process.stdout.write(`${JSON.stringify(editor.deny(reason))}\n`);
}

const self = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(self)
)
  main();
