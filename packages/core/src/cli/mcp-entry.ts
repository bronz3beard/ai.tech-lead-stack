/**
 * `tech-lead-stack mcp-entry`: prints the MCP server entry that starts the
 * toolbox, to put behind any gateway (or in an app) by hand. tls never edits
 * a gateway's settings.
 */
import fs from 'node:fs';
import path from 'node:path';

import { repoRoot } from '../mcp-server/config.js';
import { type ServerSpec, toolboxServer } from './init-plan.js';

/**
 * The built server of the clone this runs from, or null under npm/npx: a git
 * checkout holds .git, a published package does not.
 */
export function cloneEntry(): string | null {
  const entry = path.join(
    repoRoot,
    'packages',
    'core',
    'dist',
    'mcp-server.mjs'
  );
  return fs.existsSync(path.join(repoRoot, '.git')) && fs.existsSync(entry)
    ? entry
    : null;
}

/** The standard entry: command, args and an env block for your own settings. */
export const mcpEntry = (server: ServerSpec) => ({ ...server, env: {} });

export function describeEntry(server: ServerSpec): string {
  return `The MCP server entry that starts the toolbox. Add it to your gateway the way its own guide says:\n${JSON.stringify(mcpEntry(server), null, 2)}`;
}

export function runMcpEntry({
  args,
  version,
}: {
  args: string[];
  version: string;
}): number {
  const server = toolboxServer({ version, cloneEntry: cloneEntry() });
  console.log(
    args.includes('--json')
      ? JSON.stringify(mcpEntry(server), null, 2)
      : describeEntry(server)
  );
  return 0;
}
