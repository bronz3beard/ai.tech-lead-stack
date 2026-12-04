/**
 * Aristotle retention: deletes conversations nobody has touched for a given
 * number of days, with every message in them. There is no automatic deletion;
 * this runs only when an administrator runs it, and it only COUNTS unless
 * --apply is given.
 *
 * Run from the repo root:
 *   pnpm run aristotle:retention -- --days 180            count what would go
 *   pnpm run aristotle:retention -- --days 180 --apply    delete it
 *
 * The usage rows of a deleted session (tokens, cost, rule counts) hold no
 * conversation text and are kept, so spend totals do not change. A user can
 * delete a single session of their own from the page at any time.
 *
 * Needs DATABASE_URL in the environment or the repo's .env.
 */
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { existsSync } from 'fs';
import { resolve } from 'path';
import {
  parseRetentionArgs,
  retentionCutoff,
} from '../src/lib/aristotle/retention';

const ROOT_ENV = resolve(__dirname, '../../../.env');
// Never overrides a variable that is already set.
if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);

async function main(): Promise<number> {
  const { days, apply } = parseRetentionArgs(process.argv.slice(2));
  const cutoff = retentionCutoff(days, new Date());
  const where = { updatedAt: { lt: cutoff } };

  const [old, total] = await Promise.all([
    prisma.maieuticSession.count({ where }),
    prisma.maieuticSession.count(),
  ]);
  console.log(
    `${old} of ${total} sessions were last used before ${cutoff.toISOString()} (${days} days ago).`
  );

  if (!apply) {
    console.log('Dry run: nothing deleted. Add --apply to delete them.');
    return 0;
  }

  const { count } = await prisma.maieuticSession.deleteMany({ where });
  console.log(`Deleted ${count} sessions and their messages.`);
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error(
      'Aristotle retention failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
