/**
 * An adapter for an editor that keeps its hooks in one JSON file as
 * `hooks.<event>: [{ matcher, hooks: [{ type: 'command', command }] }]`
 * (Gemini CLI, Codex). It writes one such entry for the read guard and takes
 * exactly that one out again.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateJsonFile } from '../mcp-json.mjs';

/**
 * `at` is `{ folder, fileName }` under the home folder; `on` is `{ event,
 * matcher, timeout }`, the timeout in the editor's own unit.
 */
export function matcherHook({ editor, label, at, on }) {
  const mark = `read-guard.mjs" --editor ${editor}`;
  const file = () => path.join(os.homedir(), at.folder, at.fileName);
  const ours = (entry) =>
    Boolean(entry?.hooks?.some((h) => String(h.command).includes(mark)));

  /** `config` without the guard's entry, nothing else changed. */
  function cleaned(config) {
    const next = structuredClone(config);
    const kept = next.hooks?.[on.event]?.filter((entry) => !ours(entry));
    if (!kept) return next;
    if (kept.length > 0) next.hooks[on.event] = kept;
    else delete next.hooks[on.event];
    if (Object.keys(next.hooks).length === 0) delete next.hooks;
    return next;
  }

  return {
    editor,
    label,
    get installedIf() {
      return path.join(os.homedir(), at.folder);
    },
    file,
    /** The guard's entry is there; with `command`, it is exactly that one. */
    present(command) {
      let config;
      try {
        config = JSON.parse(fs.readFileSync(file(), 'utf8'));
      } catch {
        return false;
      }
      const mine = (config.hooks?.[on.event] ?? []).filter(ours);
      if (!command) return mine.length > 0;
      return mine.some((e) => e.hooks.some((h) => h.command === command));
    },
    /** Writes the entry; true when the file changed (a .bak is kept). */
    install({ command }) {
      const hooks = [{ type: 'command', command, timeout: on.timeout }];
      return updateJsonFile(file(), (config) => {
        const base = cleaned(config);
        const list = [...(base.hooks?.[on.event] ?? [])];
        list.push({ matcher: on.matcher, hooks });
        return { ...base, hooks: { ...base.hooks, [on.event]: list } };
      });
    },
    remove() {
      return fs.existsSync(file()) && updateJsonFile(file(), cleaned);
    },
  };
}
