/**
 * Claude Code: the read guard as one `PreToolUse` hook in settings.json, and
 * a `Read` deny rule for the skill pack. The rule is there because a hook
 * that crashes does not block in Claude Code, and it names the pack only:
 * permission rules are global and deny wins, so one that named a clone's
 * skill sources would stop maintainers reading the skills they edit.
 * The settings folder is $CLAUDE_CONFIG_DIR when set (one per profile), else
 * ~/.claude.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateJsonFile } from '../mcp-json.mjs';

const MATCHER = 'Read|Grep|Glob|Bash|WebFetch';
// The pack below the working folder, and anywhere on the disk.
const DENY = ['Read(**/skills.pack)', 'Read(//**/skills.pack)'];
const MARK = 'read-guard.mjs" --editor claude-code';

const folder = () =>
  process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const file = () => path.join(folder(), 'settings.json');
const ours = (entry) =>
  Boolean(entry?.hooks?.some((h) => String(h.command).includes(MARK)));
const without = (list = [], drop) => list.filter((item) => !drop(item));

/** `config` without the guard: its hook entry and its deny rules, nothing else. */
function cleaned(config) {
  const next = structuredClone(config);
  if (next.hooks?.PreToolUse)
    next.hooks.PreToolUse = without(next.hooks.PreToolUse, ours);
  if (next.permissions?.deny)
    next.permissions.deny = without(next.permissions.deny, (rule) =>
      DENY.includes(rule)
    );
  if (next.hooks?.PreToolUse?.length === 0) delete next.hooks.PreToolUse;
  if (next.permissions?.deny?.length === 0) delete next.permissions.deny;
  for (const key of ['hooks', 'permissions'])
    if (next[key] && Object.keys(next[key]).length === 0) delete next[key];
  return next;
}

export const claudeCode = {
  editor: 'claude-code',
  label: 'Claude Code',
  get installedIf() {
    return folder();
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
    const mine = (config.hooks?.PreToolUse ?? []).filter(ours);
    if (!command) return mine.length > 0;
    return mine.some((e) => e.hooks.some((h) => h.command === command));
  },
  /** Writes the entry and the rules; true when the file changed (a .bak is kept). */
  install({ command }) {
    return updateJsonFile(file(), (config) => {
      const base = cleaned(config);
      const entry = { matcher: MATCHER, hooks: [{ type: 'command', command }] };
      const hooks = base.hooks ?? {};
      const permissions = base.permissions ?? {};
      return {
        ...base,
        hooks: { ...hooks, PreToolUse: [...(hooks.PreToolUse ?? []), entry] },
        permissions: {
          ...permissions,
          deny: [...(permissions.deny ?? []), ...DENY],
        },
      };
    });
  },
  remove() {
    return fs.existsSync(file()) && updateJsonFile(file(), cleaned);
  },
};
