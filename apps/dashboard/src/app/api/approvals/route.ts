import { NextResponse } from 'next/server';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { ApprovalTargetSchema, approvePageUrl, findAccessibleProject } from '@/lib/approvals';
import { relyingParty } from '@/lib/passkeys';
import { callerErrorResponse, resolveCaller } from '@/lib/request-caller';

/**
 * @desc Tells the toolbox whether a person approved the review of one commit, so its
 *       deploy and scale skills may start (#253). Agent tokens with APPROVALS_READ only;
 *       it covers every project the token's user can access. It never approves: that
 *       takes a signed-in person and a passkey on the /approvals page.
 * @query project — the project name, as in usage events · commit — the full commit id
 * @returns 200 { approved: true, approvedBy, approvedAt } · 200 { approved: false, approveUrl }
 *          · 400 bad query · 401 · 403 (a session, or no APPROVALS_READ) · 404 no such
 *          project for this user · 429 (Retry-After)
 */
export async function GET(req: Request) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);

  const { user, token } = result.caller;
  if (!token?.scopes.includes('APPROVALS_READ')) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const params = new URL(req.url).searchParams;
  const parsed = ApprovalTargetSchema.safeParse({ project: params.get('project'), commit: params.get('commit') });
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request: give project and a full lowercase commit id.' }, { status: 400 });
  }
  const { project: name, commit } = parsed.data;

  const project = await findAccessibleProject(user, name);
  if (!project) return NextResponse.json({ message: 'Project not found' }, { status: 404 });

  const approval = await prisma.reviewApproval.findUnique({
    where: { projectId_commitSha: { projectId: project.id, commitSha: commit } },
    select: { createdAt: true, approvedBy: { select: { name: true, email: true } } },
  });
  if (approval) {
    return NextResponse.json({
      approved: true,
      approvedBy: approval.approvedBy.name ?? approval.approvedBy.email ?? 'unknown',
      approvedAt: approval.createdAt.toISOString(),
    });
  }
  return NextResponse.json({
    approved: false,
    approveUrl: approvePageUrl({ origin: relyingParty().origin, project: project.name, commit }),
  });
}
