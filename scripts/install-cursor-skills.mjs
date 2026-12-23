#!/usr/bin/env node
/**
 * Writes the Cursor skills for install.sh: the same stubs `init` and the
 * refresh write (packages/core/src/install/surfaces.mjs), one SKILL.md per
 * command of the given packs (Developer alone by default), with no skill text. A SKILL.md that an older install
 * linked into this clone is removed, so no link to a skill source is left.
 * Prints the number of stubs written.
 *
 *   node scripts/install-cursor-skills.mjs <repo root> [--packs developer,design]
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { PACKS } from '../packages/core/src/install/copies.mjs';
import {
  renderSurface,
  targetDir,
} from '../packages/core/src/install/surfaces.mjs';

const [rootArg = '.', flag, list] = process.argv.slice(2);
if (flag !== undefined && flag !== '--packs') {
  console.error(`install-cursor-skills: unknown option: ${flag}`);
  process.exit(1);
}
const packs = (list ?? 'developer').split(',').filter(Boolean);
const unknown = packs.filter((p) => !PACKS.includes(p));
if (unknown.length > 0) {
  console.error(`install-cursor-skills: unknown pack: ${unknown.join(', ')}`);
  process.exit(1);
}
const given = path.resolve(rootArg);
const root = await fs.realpath(given);
const dir = targetDir('cursor-skills');

for (const name of await fs.readdir(dir).catch(() => [])) {
  const link = await fs
    .readlink(path.join(dir, name, 'SKILL.md'))
    .catch(() => '');
  if (link.startsWith(`${root}/`) || link.startsWith(`${given}/`))
    await fs.rm(path.join(dir, name), { recursive: true });
}
const files = await renderSurface({
  surface: { id: 'cursor-skills', packs },
  root,
});
for (const { to, content } of files) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.writeFile(to, content);
}
console.log(files.length);
