import { readFile } from 'node:fs/promises';

import { type Ladder, ladderSchema } from './control-ladder-schema';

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
    throw new Error(
      `${origin} breaks the ladder schema:\n${issues.join('\n')}`
    );
  }
  return result.data;
}
