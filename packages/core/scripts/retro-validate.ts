/**
 * Retro validator (retro plan R5b, LR5), run by `scripts/retro-validate.sh` in the caller's cwd.
 *   pass <file>   one model pass (CategoryPass): exit 0 valid, 1 invalid (one ::error per issue),
 *                 3 refused (the file is not under .dev-team, is reached through a symlink, or git
 *                 does not ignore it); any other use exits 2.
 */
import { readFile } from 'node:fs/promises';

import { safeRetroPath } from '../src/lib/retro/ignored-path';
import { CategoryPassSchema } from '../src/lib/retro/proposal-schema';

const USAGE = 'Usage: retro-validate pass <file>';
const REFUSED = {
  escapes:
    'retro files live under .dev-team/ and are never reached through a symlink',
  'not-ignored': 'git does not ignore this file; add .dev-team/ to .gitignore',
};

async function main(argv: string[]): Promise<number> {
  const [command, file, ...rest] = argv;
  if (command !== 'pass' || !file || rest.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const where = await safeRetroPath(file);
  if (where === 'escapes' || where === 'not-ignored') {
    console.error(`::error file=${file}::${REFUSED[where]}`);
    return 3;
  }
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    console.error(`::error file=${file}::${(error as Error).message}`);
    return 1;
  }
  const result = CategoryPassSchema.safeParse(data);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const at = issue.path.join('.') || '(file)';
      console.error(`::error file=${file}::${at}: ${issue.message}`);
    }
    return 1;
  }
  const { category, items } = result.data;
  console.log(`pass valid: ${category}, ${items.length} items`);
  return 0;
}

main(process.argv.slice(2)).then((code) => process.exit(code));
