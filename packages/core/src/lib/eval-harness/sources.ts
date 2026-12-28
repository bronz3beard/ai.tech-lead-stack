/**
 * The producers eval-harness joins (plan E2e): the four audits' latest
 * `findings.json` under `.tls/output/<skill>/<YYYY-MM-DD>/`, parsed only with
 * the shared `findingsFileSchema`. A missing file is `not-run` with the
 * command to run; a file that does not parse is `invalid` and its findings are
 * not used. Async reads only; no model, network or child process.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import {
  type AuditFinding,
  findingsFileSchema,
} from '../findings/audit-finding-schema';
import { assertTlsFolder, readTlsFile } from '../tls-files';
import { TLS_OUTPUT } from '../tls-output';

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

/** `<dir>/<latest YYYY-MM-DD>/<name>` repo-relative, or null. `dir` is in
 * `.tls`: nothing is listed through a link. */
export async function latestDated({
  root,
  dir,
  name,
}: {
  root: string;
  dir: string;
  name: string;
}): Promise<string | null> {
  await assertTlsFolder({ root, dir: path.join(root, dir) });
  const entries = await readdir(path.join(root, dir)).catch((error) => {
    if (isMissing(error)) return [];
    throw error;
  });
  const dates = entries.filter((e) => z.iso.date().safeParse(e).success).sort();
  return dates.length ? `${dir}/${dates[dates.length - 1]}/${name}` : null;
}

/** The text of a repo-relative file, or null when it does not exist. */
export async function readIfPresent(root: string, file: string) {
  return readFile(path.join(root, file), 'utf8').catch((error) => {
    if (isMissing(error)) return null;
    throw error;
  });
}

/** A repo-relative file in `.tls`, read only when it is a plain file; null
 * when it does not exist. */
const readTlsText = async (root: string, file: string) =>
  (await readTlsFile({ root, file: path.relative('.tls', file) })) ?? null;

/** The newest dated `<name>` in `dir` and its text; a refused link stays an
 * error for the caller to report. */
async function latestText(root: string, dir: string, name: string) {
  const file = await latestDated({ root, dir, name });
  return { file, text: file ? await readTlsText(root, file) : null };
}

// Never the JSON parser's message: it quotes the file's text.
const errorsOf = (error: unknown) =>
  error instanceof z.ZodError
    ? z.prettifyError(error).split('\n')
    : error instanceof SyntaxError
      ? ['not JSON']
      : [String((error as Error).message ?? error)];

export async function readFindingsSources(root: string): Promise<{
  sources: SourceStatus[];
  findings: AuditFinding[];
}> {
  const sources: SourceStatus[] = [];
  const findings: AuditFinding[] = [];
  for (const { id, command } of FINDINGS_SOURCES) {
    const dir = `${TLS_OUTPUT}/${id}`;
    let read: { file: string | null; text: string | null };
    try {
      read = await latestText(root, dir, 'findings.json');
    } catch (error) {
      const errors = errorsOf(error);
      sources.push({ id, status: 'invalid', file: dir, command: null, errors });
      continue;
    }
    const { file, text } = read;
    if (file === null || text === null) {
      sources.push({ id, status: 'not-run', file: null, command, errors: [] });
      continue;
    }
    try {
      const parsed = findingsFileSchema.parse(JSON.parse(text));
      if (parsed.source !== id)
        throw new Error(`source ${parsed.source} is not ${id}`);
      sources.push({ id, status: 'ok', file, command: null, errors: [] });
      findings.push(...parsed.findings);
    } catch (error) {
      sources.push({
        id,
        status: 'invalid',
        file,
        command: null,
        errors: errorsOf(error),
      });
    }
  }
  return { sources, findings };
}

const aiImpactSchema = z.looseObject({
  generatedAt: z.union([z.iso.datetime({ offset: true }), z.iso.date()]),
  sufficient: z.boolean(),
  deltas: z.looseObject({ git: z.record(z.string(), z.unknown()) }),
});

/** The latest ai-impact `report.json`, narrowly: when, whether the sample was
 * sufficient, which git deltas exist. It is repo-level (no per-file data), so
 * it adds no edge and changes no priority. */
export async function readAiImpact(root: string): Promise<{
  source: SourceStatus;
  summary: {
    generatedAt: string;
    sufficient: boolean;
    gitDeltas: string[];
  } | null;
}> {
  const id = 'ai-impact-baseline';
  const script = 'scripts/ai-impact-baseline.mjs';
  const command =
    (await readIfPresent(root, script)) === null
      ? './.ai/rtk-run run ai-impact-baseline'
      : `node ${script}`;
  const dir = `${TLS_OUTPUT}/ai-impact-baseline`;
  let read: { file: string | null; text: string | null };
  try {
    read = await latestText(root, dir, 'report.json');
  } catch (error) {
    const errors = errorsOf(error);
    return {
      source: { id, status: 'invalid', file: dir, command: null, errors },
      summary: null,
    };
  }
  const { file, text } = read;
  if (file === null || text === null)
    return {
      source: { id, status: 'not-run', file: null, command, errors: [] },
      summary: null,
    };
  try {
    const { generatedAt, sufficient, deltas } = aiImpactSchema.parse(
      JSON.parse(text)
    );
    const gitDeltas = Object.keys(deltas.git).sort();
    return {
      source: { id, status: 'ok', file, command: null, errors: [] },
      summary: { generatedAt, sufficient, gitDeltas },
    };
  } catch (error) {
    return {
      source: {
        id,
        status: 'invalid',
        file,
        command: null,
        errors: errorsOf(error),
      },
      summary: null,
    };
  }
}
