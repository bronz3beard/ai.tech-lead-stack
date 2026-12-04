/**
 * Arguments of scripts/aristotle-retention.ts, which deletes old Aristotle
 * conversations. Kept apart from the script so the rules that protect data
 * (nothing is deleted without --apply, and never without an explicit age) are
 * tested without a database.
 */

export interface RetentionOptions {
  /** Sessions not touched for more than this many days are selected. */
  days: number;
  /** False (the default) only counts what would be deleted. */
  apply: boolean;
}

const MIN_DAYS = 1;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Throws on a missing or invalid --days: there is no default age to delete by. */
export function parseRetentionArgs(argv: string[]): RetentionOptions {
  const i = argv.indexOf('--days');
  const raw = i === -1 ? undefined : argv[i + 1];
  const days = Number(raw);
  if (raw === undefined || !Number.isInteger(days) || days < MIN_DAYS) {
    throw new Error(
      `--days <n> is required: a whole number of days, at least ${MIN_DAYS}.`
    );
  }
  return { days, apply: argv.includes('--apply') };
}

/** Sessions last updated before this moment are older than `days` days. */
export function retentionCutoff(days: number, now: Date): Date {
  return new Date(now.getTime() - days * MS_PER_DAY);
}
