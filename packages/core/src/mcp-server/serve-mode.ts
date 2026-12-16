/**
 * What this MCP server process serves, from TLS_SERVE:
 *   unset or "all" — tools and prompts (one editor entry, the usual install);
 *   "prompts"      — prompts only, for an entry beside a gateway that already
 *                    serves the tools, so the editor lists no tool twice.
 * Anything else stops the server: a typo must not silently serve the wrong set.
 */
export type ServeMode = 'all' | 'prompts';

export function serveMode(value: string | undefined): ServeMode {
  if (value === undefined || value === '' || value === 'all') return 'all';
  if (value === 'prompts') return 'prompts';
  throw new Error(`TLS_SERVE must be "all" or "prompts", not "${value}".`);
}
