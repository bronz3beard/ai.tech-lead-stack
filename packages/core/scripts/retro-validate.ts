/**
 * Retro validator (retro plan R5b, LR5), run by `scripts/retro-validate.sh` in the caller's cwd.
 *   pass <file>   one model pass (CategoryPass): exit 0 valid, 1 invalid; any other use exits 2.
 */
import { readFile } from 'node:fs/promises';

import { CategoryPassSchema } from '../src/lib/retro/proposal-schema';

const USAGE = 'Usage: retro-validate pass <file>';

async function main(argv: string[]): Promise<number> {
  const [command, file, ...rest] = argv;
  if (command !== 'pass' || !file || rest.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const data: unknown = JSON.parse(await readFile(file, 'utf8'));
  const result = CategoryPassSchema.safeParse(data);
  if (!result.success) return 1;
  const { category, items } = result.data;
  console.log(`pass valid: ${category}, ${items.length} items`);
  return 0;
}

main(process.argv.slice(2)).then((code) => process.exit(code));
