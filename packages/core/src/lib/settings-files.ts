import * as dotenv from 'dotenv';
import { readFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { findToolboxRoot } from './skills/repo-root';

/** Said once on stderr when there is no toolbox folder to read a .env from. */
export const NO_TOOLBOX_FOLDER =
  'No toolbox folder was found next to this program, and TECH_LEAD_STACK_ROOT is not set: settings are read only from the environment and ~/.tech-lead-stack/.env.';

/**
 * Loads the toolbox's settings files into the environment. The MCP server and
 * the reflexion command both call this, so they read the same places:
 *   1. the environment the program is started in (for the server, the `env`
 *      block of its entry in the editor's MCP settings);
 *   2. the .env of the toolbox folder (a clone; with npx this folder has none),
 *      found from `moduleDir`, the caller's own folder, or named by
 *      TECH_LEAD_STACK_ROOT. Never the folder the program is started in: that
 *      is the user's project, and its .env belongs to their app;
 *   3. ~/.tech-lead-stack/.env, the one settings file for npx installs.
 * The first place that names a variable wins, also with an empty value. A file
 * that is not there is skipped. No value is ever printed.
 */
export async function loadSettingsFiles(moduleDir: string): Promise<void> {
  const { root, ignored } = await findToolboxRoot(moduleDir);
  if (ignored) {
    const then = root
      ? 'Settings are read from the toolbox folder next to this program.'
      : 'No toolbox folder was found next to this program either: settings are read only from the environment and ~/.tech-lead-stack/.env.';
    console.error(
      `TECH_LEAD_STACK_ROOT is ignored: ${ignored}. ${then} Set it to the full path of your toolbox clone, or remove it.`
    );
  } else if (!root) console.error(NO_TOOLBOX_FOLDER);
  const files = [
    ...(root ? [path.join(root, '.env')] : []),
    path.join(os.homedir(), '.tech-lead-stack', '.env'),
  ];
  for (const file of files) {
    const text = await readFile(file, 'utf8').catch((error) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return '';
      throw new Error(
        `The settings file ${file} could not be read (${error.code}).`
      );
    });
    for (const [name, value] of Object.entries(dotenv.parse(text))) {
      if (!Object.hasOwn(process.env, name)) process.env[name] = value;
    }
  }
}
