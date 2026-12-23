/**
 * Editor hook adapters: where `init`, `uninstall` and `doctor` learn which
 * editors get the read guard. Each adapter is one file in this folder, added
 * to `hookAdapters`, and runs in `init` and `uninstall` only. An adapter is
 * `{ editor, label, installedIf, present(), install(), remove() }`: `install`
 * writes exactly its entries and `remove` takes exactly those out.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
