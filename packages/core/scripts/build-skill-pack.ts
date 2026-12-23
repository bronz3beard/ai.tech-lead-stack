/**
 * Writes the skill pack for the npm package:
 *   tsx packages/core/scripts/build-skill-pack.ts <repo root> <out file>
 * Run by scripts/stage-npm-package.mjs. A clone never needs it: the server
 * builds the same list in memory from the sources.
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import { encodePack, readSources } from '../src/lib/skills/skill-pack';

async function main() {
  const [root, out] = process.argv.slice(2);
  if (!root || !out) throw new Error('usage: build-skill-pack <root> <out>');
  const skills = await readSources(path.resolve(root));
  if (skills.length === 0) throw new Error(`no skills found under ${root}`);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, await encodePack(skills));
  console.error(`build-skill-pack: ${skills.length} skills in ${out}`);
}

main().catch((err) => {
  console.error(`build-skill-pack: ${(err as Error).message}`);
  process.exit(1);
});
