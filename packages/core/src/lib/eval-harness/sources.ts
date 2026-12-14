/**
 * The producers eval-harness joins (plan E2e), read from dated folders under
 * `.ai/output/`. Async reads only; no model, network or child process.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export interface SourceStatus {
  id: string;
  status: 'ok' | 'invalid' | 'partial' | 'not-run' | 'not-enabled';
  /** The file read, repo-relative; null when there is none. */
  file: string | null;
  /** How to produce it, when it is missing. */
  command: string | null;
  errors: string[];
}

export const FINDINGS_SOURCES = [
  { id: 'security-audit', command: '/tls:security-audit' },
  { id: 'technical-debt-auditor', command: '/tls:audit-tech-debt' },
  { id: 'clean-code', command: '/tls:clean-code-audit' },
  { id: 'product-strategist', command: '/tls:strategy-target-evaluation' },
] as const;

const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

/** `<dir>/<latest YYYY-MM-DD>/<name>` repo-relative, or null. */
export async function latestDated({
  root,
  dir,
  name,
}: {
  root: string;
  dir: string;
  name: string;
}): Promise<string | null> {
  const entries = await readdir(path.join(root, dir)).catch((error) => {
    if (isMissing(error)) return [];
    throw error;
  });
  const dates = entries.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e)).sort();
  return dates.length ? `${dir}/${dates[dates.length - 1]}/${name}` : null;
}

/** The text of a repo-relative file, or null when it does not exist. */
export async function readIfPresent(root: string, file: string) {
  return readFile(path.join(root, file), 'utf8').catch((error) => {
    if (isMissing(error)) return null;
    throw error;
  });
}
