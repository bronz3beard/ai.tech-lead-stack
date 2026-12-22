/**
 * The findings file an audit skill leaves at
 * `.tls/output/<skill-name>/<YYYY-MM-DD>/findings.json`, read by eval-harness
 * and retro. A missing file means "not run"; empty `findings`, "ran, found
 * nothing". Imports only zod: no model, network or child process.
 */
import { z } from 'zod';

export const FINDINGS_SCHEMA_VERSION = 1;
export const MAX_FINDINGS = 100;
export const MAX_EVIDENCE_CHARS = 500;

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

/** Repo-relative POSIX path: no leading `/`, `~` or drive letter, no `\` or `..`. */
export const repoPath = z
  .string()
  .min(1)
  .refine(
    (p) =>
      !/^(\/|~|[A-Za-z]:)/.test(p) &&
      !p.includes('\\') &&
      !p.split('/').includes('..'),
    'file must be a repo-relative POSIX path'
  );

export const auditFindingSchema = z.strictObject({
  id: slug,
  source: slug,
  file: repoPath,
  line: z.number().int().positive().optional(),
  symbol: z.string().trim().min(1).optional(),
  category: z.string().min(1).max(64),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  kind: z.enum(['mechanical', 'judgement']),
  evidence: z.string().min(1).max(MAX_EVIDENCE_CHARS),
});

export const findingsFileSchema = z
  .strictObject({
    schemaVersion: z.literal(FINDINGS_SCHEMA_VERSION),
    source: slug,
    generatedAt: z.iso.datetime({ offset: true }),
    findings: z.array(auditFindingSchema).max(MAX_FINDINGS),
  })
  .superRefine(({ source, findings }, ctx) => {
    const seen = new Set<string>();
    findings.forEach(({ id, source: from }, i) => {
      const at = (key: string, message: string) =>
        ctx.addIssue({ code: 'custom', path: ['findings', i, key], message });
      if (seen.has(id)) at('id', `duplicate id ${id}`);
      seen.add(id);
      if (from !== source) at('source', `${from} is not the file's ${source}`);
    });
  });

export type AuditFinding = z.infer<typeof auditFindingSchema>;
export type FindingsFile = z.infer<typeof findingsFileSchema>;
