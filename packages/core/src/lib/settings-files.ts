import * as dotenv from 'dotenv';
import { readFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

/**
 * Loads the toolbox's settings files into the environment. The MCP server and
 * the reflexion command both call this, so they read the same places:
 *   1. the environment the program is started in (for the server, the `env`
 *      block of its entry in the editor's MCP settings);
 *   2. the .env of the toolbox folder (a clone; with npx this folder has none);
 *   3. ~/.tech-lead-stack/.env, the one settings file for npx installs.
 * The first place that names a variable wins, also with an empty value. A file
 * that is not there is skipped. No value is ever printed.
 */
export async function loadSettingsFiles(repoRoot: string): Promise<void> {
  const files = [
    path.join(repoRoot, '.env'),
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
