/**
 * Editor hook adapters: where `init`, `uninstall` and `doctor` learn which
 * editors get the read guard. Each adapter is one file in this folder, added
 * to `hookAdapters`, and runs in `init` and `uninstall` only. An adapter is
 * `{ editor, label, installedIf, present(), install(), remove() }`: `install`
 * writes exactly its entries and `remove` takes exactly those out.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardHome } from '../guard-home.mjs';
import { packageRoot } from '../version.mjs';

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

export const hookAdapters = [];
export const adapterFor = (editor) =>
  hookAdapters.find((a) => a.editor === editor);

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
    };
  });
}

/** Why one test call of the guard (an `ls`) fails, or null when it is allowed. */
export function smokeGuard({ node, script }) {
  const input = { tool_name: 'Bash', tool_input: { command: 'ls' } };
  const run = spawnSync(node, [script, '--editor', 'claude-code'], {
    input: JSON.stringify({ ...input, cwd: os.tmpdir() }),
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (run.error) return run.error.message;
  if (run.status !== 0) return `exit ${run.status}`;
  return run.stdout.trim() === '' ? null : 'it refused `ls`';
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
