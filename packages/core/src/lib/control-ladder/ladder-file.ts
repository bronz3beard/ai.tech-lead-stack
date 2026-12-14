import { readFile, rename, writeFile } from 'node:fs/promises';

import { type Ladder, ladderSchema } from './control-ladder-schema';

/** Valid JSON that breaks the schema (a rule failure, not an unreadable file). */
export class LadderSchemaError extends Error {
  constructor(
    origin: string,
    readonly issues: string[]
  ) {
    super(`${origin} breaks the ladder schema:\n${issues.join('\n')}`);
  }
}

/** Reads and validates a ladder file; the error names the path and the issues. */
export async function readLadderFile(file: string): Promise<Ladder> {
  return parseLadder({ text: await readFile(file, 'utf8'), origin: file });
}

/** Parses ladder JSON from `origin` (a path, or `<ref>:<path>`). */
export function parseLadder({
  text,
  origin,
}: {
  text: string;
  origin: string;
}): Ladder {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`${origin} is not valid JSON: ${(error as Error).message}`);
  }
  const result = ladderSchema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map(
      (i) => `${i.path.join('.') || '(root)'}: ${i.message}`
    );
    throw new LadderSchemaError(origin, issues);
  }
  return result.data;
}

/**
 * Validates, then writes `ladder` exactly as given (not the schema's trimmed
 * copy) atomically: temp file + rename. An invalid ladder is never written.
 */
export async function writeLadderFile(
  file: string,
  ladder: Ladder
): Promise<void> {
  ladderSchema.parse(ladder);
  await writeFile(`${file}.tmp`, `${JSON.stringify(ladder, null, 2)}\n`);
  await rename(`${file}.tmp`, file);
}
