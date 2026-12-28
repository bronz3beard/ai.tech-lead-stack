/** Reads and parses the TypeScript and JavaScript files. A file that cannot be
 * read or walked is named with the reason, so it cannot end the run. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';

import { parseSource } from './ast';

/** Every walk over a tree calls itself once per level. The stack ends such a
 * walk between 2,000 and 3,000 levels; code written by hand has under 100. */
const MAX_DEPTH = 1_500;

/** Counted with a list: a walk that calls itself is what must be avoided. */
function isTooDeep(sf: ts.SourceFile): boolean {
  let level: ts.Node[] = [sf];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) return true;
    const next: ts.Node[] = [];
    for (const n of level) ts.forEachChild(n, (c) => void next.push(c));
    level = next;
  }
  return false;
}

export async function readSources({
  root,
  files,
}: {
  root: string;
  files: readonly string[];
}): Promise<{ sources: ts.SourceFile[]; skipped: string[] }> {
  const skipped: string[] = [];
  const read = files.map(async (file) => {
    try {
      const text = await readFile(path.join(root, file), 'utf8');
      const sf = parseSource({ path: file, text });
      if (!isTooDeep(sf)) return [sf];
      skipped.push(`${file}: not read (nested too deep)`);
    } catch (error) {
      // The parser runs out of stack on some of these files itself.
      const reason =
        error instanceof RangeError
          ? 'nested too deep'
          : (error as NodeJS.ErrnoException).code;
      skipped.push(`${file}: not read (${reason})`);
    }
    return [];
  });
  return { sources: (await Promise.all(read)).flat(), skipped };
}
