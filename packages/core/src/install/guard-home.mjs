/**
 * The read guard's home: ~/.tech-lead-stack/hooks/. Editors' hook entries
 * point at this fixed path, so an upgrade that moves the package (the npx
 * cache, for one) never breaks them. The refresh at server start copies the
 * guard here, and `init` calls the same function before it writes a hook
 * entry. Async I/O only, like the rest of the refresh path.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { packageRoot } from './version.mjs';

const FILES = ['read-guard.mjs', 'toolbox-sources.json'];

export const guardHome = (home = os.homedir()) =>
  path.join(home, '.tech-lead-stack', 'hooks');

/**
 * Copies the guard's files that differ from this package's into their home.
 * Returns the names written: none when the copy is current.
 */
export async function copyReadGuard({ home = os.homedir() } = {}) {
  const from = path.join(await packageRoot(), 'hooks');
  const dir = guardHome(home);
  const written = [];
  for (const name of FILES) {
    const text = await fs.readFile(path.join(from, name), 'utf8');
    const file = path.join(dir, name);
    const now = await fs.readFile(file, 'utf8').catch(() => null);
    if (now === text) continue;
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${file}.tmp.${process.pid}`;
    await fs.writeFile(tmp, text);
    await fs.rename(tmp, file); // swapped in whole: a hook may be running
    written.push(name);
  }
  return written;
}
