#!/usr/bin/env node
/**
 * Writes the Cursor skills for install.sh: the same stubs `init` and the
 * refresh write (packages/core/src/install/surfaces.mjs), one SKILL.md per
 * engineering command, with no skill text. A SKILL.md that an older install
 * linked into this clone is removed, so no link to a skill source is left.
 * Prints the number of stubs written.
 *
 *   node scripts/install-cursor-skills.mjs <repo root>
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  renderSurface,
  targetDir,
} from '../packages/core/src/install/surfaces.mjs';

const given = path.resolve(process.argv[2] ?? '.');
const root = await fs.realpath(given);
const dir = targetDir('cursor-skills');

for (const name of await fs.readdir(dir).catch(() => [])) {
  const link = await fs
    .readlink(path.join(dir, name, 'SKILL.md'))
    .catch(() => '');
  if (link.startsWith(`${root}/`) || link.startsWith(`${given}/`))
    await fs.rm(path.join(dir, name), { recursive: true });
}
const files = await renderSurface({ surface: { id: 'cursor-skills' }, root });
for (const { to, content } of files) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.writeFile(to, content);
}
console.log(files.length);
