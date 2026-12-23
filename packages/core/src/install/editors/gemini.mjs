/**
 * Gemini CLI: the read guard as one `BeforeTool` hook in
 * ~/.gemini/settings.json, for its file reads, its searches, its web fetch,
 * its shell and MCP tools.
 * Written from the plan's notes; not yet run against a real Gemini CLI.
 */
import { matcherHook } from './matcher-hook.mjs';

// Tool names from geminicli.com/docs/reference/tools (search_file_content is
// the older name of grep_search); none confirmed against a running Gemini CLI.
const MATCHER = [
  ...['read_file', 'read_many_files', 'glob', 'grep_search'],
  ...['search_file_content', 'list_directory', 'web_fetch'],
  ...['run_shell_command', 'mcp_.*'],
].join('|');

export const gemini = matcherHook({
  editor: 'gemini',
  label: 'Gemini CLI',
  at: { folder: '.gemini', fileName: 'settings.json' },
  on: {
    event: 'BeforeTool',
    matcher: MATCHER,
    timeout: 30_000, // milliseconds (geminicli.com/docs/hooks/reference)
  },
});
