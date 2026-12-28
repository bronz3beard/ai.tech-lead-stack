import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runHarness } from '../../run-harness';
import { ladderV1 } from './inputs';

/** Repo-relative path → text. */
export type Files = Record<string, string>;

/** The graph of a temporary repository that holds `files`. */
export async function graphOf(
  files: Files,
  ladder: Parameters<typeof runHarness>[0]['ladder'] = ladderV1
) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'eh-graph-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), text);
    }
    const now = new Date('2026-12-24T00:00:00Z');
    return await runHarness({ root, mode: 'script-only', ladder, now });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
