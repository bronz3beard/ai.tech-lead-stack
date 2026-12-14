/**
 * One finding an audit skill reports, read by eval-harness and retro.
 * Imports only zod: no model, network or child process.
 */
import { z } from 'zod';

export const MAX_EVIDENCE_CHARS = 500;

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

/** Repo-relative POSIX path: no leading `/`, `~` or drive letter, no `\` or `..`. */
const repoPath = z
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

export type AuditFinding = z.infer<typeof auditFindingSchema>;
