/**
 * The stack context a planning prompt gets (reflexion-loop): the one-line
 * stack summary, then the root-level manifests discovery found, most-used
 * language first, at most eight, each cut to `maxCharsPerFile`. The manifest
 * names come from the stack table only. Async I/O only.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { scanStack } from './scan';
import { stackLine } from './stack';

export async function stackContext(
  root: string,
  maxCharsPerFile = 1800
): Promise<string> {
  const stack = await scanStack(root);
  const files = stack
    .flatMap((l) => l.manifests)
    .filter((f) => !f.includes('/'))
    .slice(0, 8);
  const chunks = await Promise.all(
    files.map(async (f) => {
      const text = await readFile(path.join(root, f), 'utf8');
      return `### ${f}\n\`\`\`\n${text.slice(0, maxCharsPerFile)}\n\`\`\``;
    })
  );
  return [`stack: ${stackLine(stack)}`, ...chunks].join('\n\n');
}
