import { getServerSession } from 'next-auth';
import Link from 'next/link';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { ApprovalTargetSchema, findAccessibleProject } from '@/lib/approvals';
import { authOptions } from '@/lib/auth';
import ApproveButton from './ApproveButton';

type ApprovalsPageProps = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

/**
 * Where a person approves the review of one commit with their passkey (#253). The toolbox
 * links here when a deploy or scale skill is blocked; the approval covers that commit only.
 */
export default async function ApprovalsPage({ searchParams }: ApprovalsPageProps) {
  const params = await searchParams;
  const target = ApprovalTargetSchema.safeParse({ project: params.project, commit: params.commit });

  return (
    <main className="max-w-2xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      <h1 className="text-3xl font-bold text-foreground">Approve a review</h1>
      {target.success ? (
        <ApprovalBody project={target.data.project} commit={target.data.commit} />
      ) : (
        <p>This link has no valid project and commit. Use the link the agent gave you.</p>
      )}
    </main>
  );
}

async function ApprovalBody({ project: name, commit }: { project: string; commit: string }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return (
      <p>
        <Link href="/signin" className="underline">Sign in</Link>, then open this link again.
      </p>
    );
  }

  const project = await findAccessibleProject(session.user, name);
  if (!project) return <p>Project not found, or you do not have access to it.</p>;

  const approval = await prisma.reviewApproval.findUnique({
    where: { projectId_commitSha: { projectId: project.id, commitSha: commit } },
    select: { createdAt: true, approvedBy: { select: { name: true, email: true } } },
  });
  const commitUrl = project.githubFullName ? `https://github.com/${project.githubFullName}/commit/${commit}` : null;

  return (
    <section aria-labelledby="approval-target" className="space-y-4">
      <h2 id="approval-target" className="sr-only">What you are approving</h2>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Project</dt>
        <dd>{project.name}</dd>
        <dt className="text-muted-foreground">Commit</dt>
        <dd>
          {commitUrl ? (
            <a href={commitUrl} target="_blank" rel="noopener noreferrer" className="underline break-all">
              <code>{commit}</code>
            </a>
          ) : (
            <code className="break-all">{commit}</code>
          )}
        </dd>
      </dl>
      {approval ? (
        <p role="status" className="text-sm">
          Already approved by {approval.approvedBy.name ?? approval.approvedBy.email ?? 'unknown'} at{' '}
          {approval.createdAt.toISOString()}.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Approve only if you reviewed this exact commit. It lets the agent run deploy and scale skills (pull
            requests, changelogs, release notes, capacity plans) for this commit. Any new commit needs a new approval.
          </p>
          <ApproveButton project={project.name} commit={commit} />
        </>
      )}
    </section>
  );
}
