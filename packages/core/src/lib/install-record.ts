/**
 * The one TypeScript reader of ~/.tech-lead-stack/installed.json, the record
 * `init` and `install.sh` write (install/copies.mjs). The MCP server reads it
 * here, with async I/O, and never imports the install code: that is `.mjs`,
 * which Jest cannot load.
 */
import { readFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { z } from 'zod';

import { packEnum } from './skills/frontmatter-schema';

export type Pack = z.infer<typeof packEnum>;

export const INSTALL_RECORD_FILE = path.join(
  os.homedir(),
  '.tech-lead-stack',
  'installed.json'
);

const recordSchema = z.object({ packs: z.array(z.unknown()).optional() });

/**
 * The packs installed on this machine, in the order `packEnum` lists them.
 * Developer is always one of them. With no record (a clone where `init` never
 * ran), an unreadable one, or one written before packs existed, it is the only
 * one. A name this version does not know is ignored.
 */
export async function readInstalledPacks(
  file: string = INSTALL_RECORD_FILE
): Promise<Pack[]> {
  const text = await readFile(file, 'utf8').catch(() => null);
  let recorded: unknown[] = [];
  try {
    recorded = recordSchema.parse(JSON.parse(text ?? '{}')).packs ?? [];
  } catch {
    recorded = [];
  }
  return packEnum.options.filter(
    (pack) => pack === 'developer' || recorded.includes(pack)
  );
}
