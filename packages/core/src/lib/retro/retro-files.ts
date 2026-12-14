import { readFile } from 'node:fs/promises';
import type { z } from 'zod';

import { safeRetroPath } from './ignored-path';

/** Why a retro file path is refused (exit 3 in every retro CLI). */
const REFUSED = {
  escapes:
    'retro files live under .dev-team/ and are never reached through a symlink',
  'not-ignored': 'git does not ignore this file; add .dev-team/ to .gitignore',
};

/** Prints why, and returns true, when retro may not read or write `file`. */
export async function refused(file: string): Promise<boolean> {
  const where = await safeRetroPath(file);
  if (where !== 'escapes' && where !== 'not-ignored') return false;
  console.error(`::error file=${file}::${REFUSED[where]}`);
  return true;
}

/** The parsed file, or undefined after one ::error per problem. */
export async function readValid<T>(
  file: string,
  schema: z.ZodType<T>
): Promise<T | undefined> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    console.error(`::error file=${file}::${(error as Error).message}`);
    return undefined;
  }
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    const at = issue.path.join('.') || '(file)';
    console.error(`::error file=${file}::${at}: ${issue.message}`);
  }
  return undefined;
}
