/**
 * Antigravity: the read guard as one named hook, `tls-read-guard`, in
 * ~/.gemini/config/hooks.json, which the app, the IDE and the `agy` CLI all
 * read. Antigravity lets a call through when a hook fails to run.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateJsonFile } from '../mcp-json.mjs';

const NAME = 'tls-read-guard';
// read_file, run_command, call_mcp_tool, read_resource and mcp_<server>_<tool>
// are named in Antigravity's hooks documentation. The others are not: they
// are set in case it sends them. None is confirmed by a recorded run.
const MATCHER = [
  ...['read_file', 'run_command', 'call_mcp_tool', 'read_resource', 'mcp_.*'],
  ...['view_file', 'grep_search', 'find_by_name', 'list_dir'],
  'read_url_content',
].join('|');

const file = () => path.join(os.homedir(), '.gemini', 'config', 'hooks.json');

function without(config) {
  const rest = { ...config };
  delete rest[NAME];
  return rest;
}

export const antigravity = {
  editor: 'antigravity',
  label: 'Antigravity',
  get installedIf() {
    return path.join(os.homedir(), '.gemini', 'antigravity');
  },
  file,
  /** The guard's hook is there; with `command`, it runs exactly that one. */
  present(command) {
    let hook;
    try {
      hook = JSON.parse(fs.readFileSync(file(), 'utf8'))[NAME];
    } catch {
      return false;
    }
    if (!command) return Boolean(hook);
    return hook?.PreToolUse?.[0]?.hooks?.[0]?.command === command;
  },
  /** Writes the hook; true when the file changed (a .bak is kept). */
  install({ command }) {
    const hooks = [{ type: 'command', command, timeout: 30 }];
    return updateJsonFile(file(), (config) => ({
      ...without(config),
      [NAME]: { PreToolUse: [{ matcher: MATCHER, hooks }] },
    }));
  },
  remove() {
    return fs.existsSync(file()) && updateJsonFile(file(), without);
  },
};
