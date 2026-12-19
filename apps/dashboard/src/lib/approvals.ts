import { z } from 'zod';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { normalizeProjectName } from '@zenithfoundry/tech-lead-stack/trace-utils';
import { getProjectAccessFilter } from '@/lib/access';
import type { PasskeyPurpose } from '@/lib/passkeys';

/** A full commit id: 40 hex characters, or 64 in a SHA-256 repository. Lowercase only, so one commit has one spelling. */
export const CommitShaSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, 'a full lowercase commit id');

/** The project and commit an approval is for, as the toolbox and the approve page name them. */
export const ApprovalTargetSchema = z.object({
  project: z.string().trim().min(1).max(200),
  commit: CommitShaSchema,
});

/** The passkey challenge purpose for approving one commit, so its answer cannot approve another. */
export function approvalPurpose(projectId: string, commitSha: string): PasskeyPurpose {
  return `approve:${projectId}:${commitSha}`;
}

/** The web app page where a person approves this commit. */
export function approvePageUrl(input: { origin: string; project: string; commit: string }): string {
  const url = new URL('/approvals', input.origin);
  url.searchParams.set('project', input.project);
  url.searchParams.set('commit', input.commit);
  return url.toString();
}

export type ApprovalProject = { id: string; name: string; githubFullName: string | null };

/**
 * The project this person can access named `name`: the exact name first, else the one
 * project whose name matches the way usage events compare names (normalizeProjectName).
 * Null when none matches or several do, since approving the wrong project is worse than
 * asking. Projects the person cannot access are never matched.
 */
export async function findAccessibleProject(
  user: { id: string; role: string; email?: string | null },
  name: string
): Promise<ApprovalProject | null> {
  const projects = await prisma.project.findMany({
    where: getProjectAccessFilter(user),
    select: { id: true, name: true, githubFullName: true },
  });
  const exact = projects.find((p) => p.name === name);
  if (exact) return exact;
  const wanted = normalizeProjectName(name);
  const matches = projects.filter((p) => normalizeProjectName(p.name) === wanted);
  return matches.length === 1 ? matches[0] : null;
}
