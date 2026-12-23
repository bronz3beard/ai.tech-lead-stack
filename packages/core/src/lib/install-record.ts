/**
 * The one TypeScript reader of ~/.tech-lead-stack/installed.json, the record
 * `init` and `install.sh` write (install/copies.mjs). The MCP server reads it
 * here, with async I/O, and never imports the install code: that is `.mjs`,
 * which Jest cannot load.
 */
import { readFile, rename, writeFile } from 'fs/promises';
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

export const UPGRADE_NOTE_FILE = path.join(
  path.dirname(INSTALL_RECORD_FILE),
  'upgrade-note.json'
);

const noteSchema = z.object({
  removed: z.array(z.string()),
  kept: z.array(z.string()),
  shownAt: z.string().nullish(),
});

export type UpgradeNote = Pick<z.infer<typeof noteSchema>, 'removed' | 'kept'>;

/**
 * The note the refresh left when it moved this install to the Developer pack
 * (install/refresh.mjs), or null: there is none, it cannot be read, or it was
 * shown already.
 */
export async function pendingUpgradeNote(
  file: string = UPGRADE_NOTE_FILE
): Promise<UpgradeNote | null> {
  try {
    const note = noteSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    return note.shownAt ? null : note;
  } catch {
    return null;
  }
}

/**
 * The pending note as text, once: the file is marked shown (temp file, then
 * rename) before the text is returned, so the next call gives null. If it
 * cannot be marked, nothing is shown here; `doctor` still shows it. Two
 * servers that start together may each show it once.
 */
export async function takeUpgradeNote(
  file: string = UPGRADE_NOTE_FILE
): Promise<string | null> {
  const note = await pendingUpgradeNote(file);
  if (!note) return null;
  const shown = { ...note, shownAt: new Date().toISOString() };
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(shown, null, 2)}\n`);
    await rename(temp, file);
  } catch {
    return null;
  }
  const count = note.removed.length;
  return [
    'Note from tech-lead-stack for the user (shown once; pass it on): this install is now the Developer pack.',
    ...(count > 0
      ? [
          `- ${count} file${count === 1 ? '' : 's'} of the design, product-manager and recruiting skills, and of skills that no longer ship, ${count === 1 ? 'was' : 'were'} removed.`,
        ]
      : []),
    '- Design, product-manager and recruiting skills are optional packs. Add one with `tech-lead-stack init --design` (design and UI), `tech-lead-stack init --pm` (product managers) or `tech-lead-stack init --hr` (recruiting).',
    ...(note.kept.length > 0
      ? [`- Kept, because you changed them: ${note.kept.join(', ')}.`]
      : []),
    '- Run `tech-lead-stack init` once to add the read guard, which stops an agent from reading skill files on disk.',
  ].join('\n');
}
