/**
 * Codex: the read guard as one `PreToolUse` hook for `Bash` in
 * ~/.codex/hooks.json. Codex hooks see shell commands only, so the guard
 * checks the command's text. Codex asks the user to trust a new hook once.
 */
import { matcherHook } from './matcher-hook.mjs';

export const codex = matcherHook({
  editor: 'codex',
  label: 'Codex',
  at: { folder: '.codex', fileName: 'hooks.json' },
  on: { event: 'PreToolUse', matcher: 'Bash', timeout: 30 }, // seconds
});
