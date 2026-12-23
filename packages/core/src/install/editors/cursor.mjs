/**
 * Cursor: the read guard in ~/.cursor/hooks.json, as a `preToolUse` hook for
 * `Read` and a `beforeShellExecution` hook. Both are `failClosed` (Cursor then
 * blocks the call when the hook cannot run), so `init` writes them only after
 * a test call of the guard passed; `doctor` says when their node is gone.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateJsonFile } from '../mcp-json.mjs';

const MARK = 'read-guard.mjs" --editor cursor';
const EVENTS = { preToolUse: { matcher: 'Read' }, beforeShellExecution: {} };

const file = () => path.join(os.homedir(), '.cursor', 'hooks.json');
const ours = (hook) => String(hook?.command).includes(MARK);

/** `config` without the guard's entries, nothing else changed. */
function cleaned(config) {
  const next = structuredClone(config);
  for (const event of Object.keys(EVENTS)) {
    if (!next.hooks?.[event]) continue;
    next.hooks[event] = next.hooks[event].filter((hook) => !ours(hook));
    if (next.hooks[event].length === 0) delete next.hooks[event];
  }
  return next;
}

export const cursor = {
  editor: 'cursor',
  label: 'Cursor',
  get installedIf() {
    return path.dirname(file());
  },
  file,
  /** The guard's entries are there; with `command`, each is exactly that one. */
  present(command) {
    let config;
    try {
      config = JSON.parse(fs.readFileSync(file(), 'utf8'));
    } catch {
      return false;
    }
    const mine = Object.keys(EVENTS).map((event) =>
      config.hooks?.[event]?.find(ours)
    );
    if (!command) return mine.some(Boolean);
    return mine.every((hook) => hook?.command === command);
  },
  /** Writes both entries; true when the file changed (a .bak is kept). */
  install({ command }) {
    return updateJsonFile(file(), (config) => {
      const base = cleaned(config);
      const hooks = { ...base.hooks };
      const entry = (extra) => ({ command, ...extra, failClosed: true });
      for (const [event, extra] of Object.entries(EVENTS))
        hooks[event] = [...(hooks[event] ?? []), entry(extra)];
      return { version: 1, ...base, hooks };
    });
  },
  remove() {
    return fs.existsSync(file()) && updateJsonFile(file(), cleaned);
  },
};
