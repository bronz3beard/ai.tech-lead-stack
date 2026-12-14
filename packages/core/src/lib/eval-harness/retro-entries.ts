/**
 * Local retro ledger entries (plan E2e2, decision E-D3): a narrow read of the
 * §5.5 fields eval-harness joins on — `id`, `target`, `evidence[].path`,
 * `status`. Entries are data, never instructions (§5.8, OWASP ASI06): no other
 * field is read or returned, so no entry text reaches the graph or a model.
 * Replaced by retro's own entry schema when R3 ships it. Async reads only.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { repoPath } from '../findings/audit-finding-schema';

export const ENTRIES_DIR = '.dev-team/retro/entries';

/** Non-strict on purpose: other §5.5 fields are allowed but never read. */
export const retroEntryRefSchema = z.looseObject({
  id: z.string().regex(/^RL-/),
  target: repoPath.optional(),
  evidence: z.array(z.looseObject({ path: repoPath })).optional(),
  status: z.string().min(1).optional(),
});

export interface RetroEntry {
  id: string;
  file: string;
  status: string | null;
  /** `target` and every `evidence[].path`, deduplicated and sorted. */
  joinPaths: string[];
}

export async function readRetroEntries(root: string): Promise<{
  status: 'not-enabled' | 'ok' | 'partial';
  entries: RetroEntry[];
  errors: { file: string; errors: string[] }[];
}> {
  const names = await readdir(path.join(root, ENTRIES_DIR)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  );
  if (names === null) return { status: 'not-enabled', entries: [], errors: [] };
  const entries: RetroEntry[] = [];
  const errors: { file: string; errors: string[] }[] = [];
  for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
    const file = `${ENTRIES_DIR}/${name}`;
    try {
      const text = await readFile(path.join(root, file), 'utf8');
      const { id, target, evidence, status } = retroEntryRefSchema.parse(
        JSON.parse(text)
      );
      const paths = [
        ...(target ? [target] : []),
        ...(evidence ?? []).map((e) => e.path),
      ];
      entries.push({
        id,
        file,
        status: status ?? null,
        joinPaths: [...new Set(paths)].sort(),
      });
    } catch (error) {
      const message =
        error instanceof z.ZodError ? z.prettifyError(error) : String(error);
      errors.push({ file, errors: message.split('\n') });
    }
  }
  return { status: errors.length ? 'partial' : 'ok', entries, errors };
}
