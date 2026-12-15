/**
 * The stack context a planning prompt gets (reflexion-loop and the dashboard
 * Reflexion route): the one-line stack summary, then the root-level manifests
 * discovery found, most-used language first, at most eight, each cut to
 * `maxCharsPerFile`. The manifest names come from the stack table only.
 * Async I/O only.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { inSkippedDir, listFiles } from './scan';
import { discoverStack, stackLine } from './stack';

/** The context from any file list and reader (a GitHub tree, say); `read`
 * returns null for a file it cannot read, which is left out. */
export async function stackContextFrom(
  files: string[],
  read: (file: string) => Promise<string | null>,
  maxCharsPerFile = 1800
): Promise<string> {
  const stack = discoverStack(files.filter((f) => !inSkippedDir(f)));
  const manifests = stack
    .flatMap((l) => l.manifests)
    .filter((f) => !f.includes('/'))
    .slice(0, 8);
  const chunks = await Promise.all(
    manifests.map(async (f) => {
      const text = await read(f);
      return text === null
        ? null
        : `### ${f}\n\`\`\`\n${text.slice(0, maxCharsPerFile)}\n\`\`\``;
    })
  );
  return [
    `stack: ${stackLine(stack)}`,
    ...chunks.filter((c) => c !== null),
  ].join('\n\n');
}

export async function stackContext(
  root: string,
  maxCharsPerFile = 1800
): Promise<string> {
  return stackContextFrom(
    await listFiles(root),
    (f) => readFile(path.join(root, f), 'utf8'),
    maxCharsPerFile
  );
}
