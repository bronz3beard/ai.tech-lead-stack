/**
 * Editor hook adapters: where `init`, `uninstall` and `doctor` learn which
 * editors get the read guard. Each adapter is one file in this folder, added
 * to `hookAdapters`, and runs in `init` and `uninstall` only. An adapter is
 * `{ editor, label, installedIf, file(), present(command?), install({ command
 * }), remove() }`: `install` writes exactly its entries and `remove` takes
 * exactly those out; `present(command)` is true only for that exact command.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyReadGuard, guardHome } from '../guard-home.mjs';
import { packageRoot } from '../version.mjs';
import { antigravity } from './antigravity.mjs';
import { claudeCode } from './claude-code.mjs';
import { codex } from './codex.mjs';
import { cursor } from './cursor.mjs';
import { gemini } from './gemini.mjs';

const home = os.homedir();

/** Editors that get hooks from `init` but no MCP entry: that is added by hand. */
export const hooksOnlyEditors = [
  { editor: 'codex', label: 'Codex', installedIf: path.join(home, '.codex') },
  {
    editor: 'antigravity',
    label: 'Antigravity',
    installedIf: path.join(home, '.gemini', 'antigravity'),
  },
];
export const hooksOnlyNames = hooksOnlyEditors.map((e) => e.editor);

export const hookAdapters = [claudeCode, cursor, antigravity, gemini, codex];
export const adapterFor = (editor) =>
  hookAdapters.find((a) => a.editor === editor);

/** Where an adapter notes what was the user's own, so `remove` leaves it. */
export const guardNotes = (home = os.homedir()) =>
  path.join(guardHome(home), 'own-rules.json');

/** What an editor's hook entry runs: this node, and the guard in its home. */
export const guardCommand = (editor, home = os.homedir()) =>
  `"${process.execPath}" "${path.join(guardHome(home), 'read-guard.mjs')}" --editor ${editor}`;

/** Plain facts for the planners (Jest loads those, so they never import this). */
export function hookEditorFacts() {
  const known = [...hookAdapters, ...hooksOnlyEditors];
  return [...new Set(known.map((e) => e.editor))].map((editor) => {
    const { label, installedIf } = known.find((e) => e.editor === editor);
    return {
      editor,
      label,
      installed: fs.existsSync(installedIf),
      hooksOnly: hooksOnlyNames.includes(editor),
      adapter: Boolean(adapterFor(editor)),
      present: adapterFor(editor)?.present() ?? false,
      current: adapterFor(editor)?.present(guardCommand(editor)) ?? false,
    };
  });
}

/** Why one test call of the guard (an `ls`) fails, or null when it is allowed. */
export function smokeGuard({ node, script, editor = 'claude-code' }) {
  const input = {
    tool_name: 'Bash',
    tool_input: { command: 'ls' },
    toolCall: { name: 'run_command', args: { CommandLine: 'ls' } },
  };
  const run = spawnSync(node, [script, '--editor', editor], {
    input: JSON.stringify({ ...input, cwd: os.tmpdir() }),
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (run.error) return run.error.message;
  if (run.status !== 0) return `exit ${run.status}`;
  return /deny/.test(run.stdout) ? 'it refused `ls`' : null;
}

// Every settings file an entry was written to, one path per line, kept in the
// guard's home: profiles (CLAUDE_CONFIG_DIR) are folders nothing else lists.
const usedInFile = (home) => path.join(guardHome(home), 'used-in');
export const usedIn = (home) =>
  fs.existsSync(usedInFile(home))
    ? fs.readFileSync(usedInFile(home), 'utf8').split('\n').filter(Boolean)
    : [];
const runsGuard = (file) =>
  fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('read-guard');

/**
 * Puts the guard in place for one editor, in this order: copy the script to
 * its home, record the node it runs with, make one test call, and only then
 * write the editor's entries. Throws, with no entry written, when a step
 * fails. Returns the path of the backup, the settings file as it was, or null
 * when there was no file or nothing changed.
 */
export async function installHooks(editor, home = os.homedir()) {
  await copyReadGuard({ home });
  const script = path.join(guardHome(home), 'read-guard.mjs');
  const node = process.execPath;
  fs.writeFileSync(path.join(guardHome(home), 'node-path'), `${node}\n`);
  const failed = smokeGuard({ node, script, editor });
  if (failed) throw new Error(`the read guard's test call failed (${failed})`);
  const adapter = adapterFor(editor);
  const had = fs.existsSync(adapter.file());
  const command = guardCommand(editor, home);
  const changed = adapter.install({ command, notes: guardNotes(home) });
  const files = [...new Set([...usedIn(home), adapter.file()])];
  fs.writeFileSync(usedInFile(home), `${files.join('\n')}\n`);
  return changed && had ? `${adapter.file()}.bak` : null;
}

/**
 * Deletes the guard's home, unless an entry still runs the guard: an editor's
 * here, or one in a settings file of another profile. Returns those files.
 */
export function removeGuardHome(home = os.homedir()) {
  const still = usedIn(home).filter(runsGuard);
  if (still.length > 0 || hookAdapters.some((a) => a.present())) return still;
  fs.rmSync(guardHome(home), { recursive: true, force: true });
  return [];
}

/** What `doctor` checks about the guard in its home (cli/doctor-checks.ts). */
export async function guardFacts(home = os.homedir()) {
  const script = path.join(guardHome(home), 'read-guard.mjs');
  const read = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const text = read(script);
  const node = read(path.join(guardHome(home), 'node-path'))?.trim() || null;
  const shipped = path.join(await packageRoot(), 'hooks', 'read-guard.mjs');
  const nodeFound = Boolean(node && fs.existsSync(node));
  return {
    used: hookAdapters.some((a) => a.present()),
    present: text !== null,
    current: text === read(shipped),
    node,
    nodeFound,
    smoke: text !== null && nodeFound ? smokeGuard({ node, script }) : null,
  };
}
