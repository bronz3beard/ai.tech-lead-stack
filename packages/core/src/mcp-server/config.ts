import * as path from 'path';
import { fileURLToPath } from 'url';
import { loadSettingsFiles } from '../lib/settings-files.js';
import { findRepoRoot } from '../lib/skills/repo-root.js';

/**
 * Robust environment configuration for the MCP server.
 * This is separated into its own module to ensure it can be imported
 * as the very first side-effect in the application entry point,
 * avoiding race conditions with hoisted ESM imports.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = findRepoRoot(__dirname);

// Where settings come from, first match wins: the client's MCP `env` block
// (or a gateway passing its env down), then the two settings files. The order
// and the loader are in lib/settings-files.ts, shared with the reflexion
// command. LOCAL_MODEL_CLASS has two more copies of this order; see
// scripts/__tests__/model-class-parity.test.mjs.
// A file that is there but cannot be read does not end the import: the server
// says it in one line and stops, doctor reports it, init goes on.
// The toolbox folder for settings comes from this file's own folder, never
// from repoRoot: that falls back to the working directory, the user's project.
const settingsError: string | undefined = await loadSettingsFiles(__dirname)
  .then(() => undefined)
  .catch((error: Error) => error.message);

// Never read .env from the current folder: an editor starts this server inside
// the user's project, and that file belongs to their app (see lib/prisma.ts).
process.env.TLS_SKIP_CWD_ENV = '1';

export { repoRoot, settingsError };
