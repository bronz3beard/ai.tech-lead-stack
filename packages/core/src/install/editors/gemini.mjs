/**
 * Gemini CLI: the read guard as one `BeforeTool` hook in
 * ~/.gemini/settings.json, for its file reads, its shell and MCP tools.
 * Written from the plan's notes; not yet run against a real Gemini CLI.
 */
import { matcherHook } from './matcher-hook.mjs';

export const gemini = matcherHook({
  editor: 'gemini',
  label: 'Gemini CLI',
  at: { folder: '.gemini', fileName: 'settings.json' },
  on: {
    event: 'BeforeTool',
    matcher: 'read_file|read_many_files|run_shell_command|mcp_.*',
    timeout: 30_000, // milliseconds (geminicli.com/docs/hooks/reference)
  },
});
