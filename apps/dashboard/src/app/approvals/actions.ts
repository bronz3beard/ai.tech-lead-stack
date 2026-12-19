'use server';

import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { ApprovalTargetSchema, approvalPurpose, findAccessibleProject } from '@/lib/approvals';
import { authOptions } from '@/lib/auth';
import { consumeChallenge, relyingParty, saveChallenge } from '@/lib/passkeys';

// Server actions need a browser session, so an agent token can never call these: only a
// signed-in person with one of their own passkeys approves (#253).

const NOT_CHECKED = 'Your passkey could not be checked, so nothing was approved. Try again.';

async function requireUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error('Unauthorized');
  return session.user;
}

/** Step 1 of approving: passkey options for this person's own passkeys, tied to this one commit. */
export async function startApproval(
  input: unknown
): Promise<{ options: PublicKeyCredentialRequestOptionsJSON } | { error: string }> {
  const user = await requireUser();
  const target = ApprovalTargetSchema.safeParse(input);
  if (!target.success) return { error: 'This link has no valid project and commit.' };

  const project = await findAccessibleProject(user, target.data.project);
  if (!project) return { error: 'Project not found.' };

  const passkeys = await prisma.passkey.findMany({ where: { userId: user.id }, select: { id: true, transports: true } });
  if (passkeys.length === 0) return { error: 'Add a passkey under Settings → Passkeys first.' };

  const options = await generateAuthenticationOptions({
    rpID: relyingParty().rpID,
    allowCredentials: passkeys.map((p) => ({ id: p.id, transports: p.transports })),
    userVerification: 'required',
  });
  await saveChallenge({
    userId: user.id,
    challenge: options.challenge,
    purpose: approvalPurpose(project.id, target.data.commit),
  });
  return { options };
}

const FinishSchema = ApprovalTargetSchema.extend({
  // Checked in full by verifyAuthenticationResponse; this only rejects junk early.
  response: z.looseObject({ id: z.string().min(1), type: z.literal('public-key') }),
});

export type ApprovalResult = { approvedBy: string; approvedAt: Date } | { error: string };

/** Step 2 of approving: checks the passkey answer, then records who approved this commit. */
export async function finishApproval(input: unknown): Promise<ApprovalResult> {
  const user = await requireUser();
  const parsed = FinishSchema.safeParse(input);
  if (!parsed.success) return { error: 'This link has no valid project and commit.' };
  const { commit, response } = parsed.data;

  const project = await findAccessibleProject(user, parsed.data.project);
  if (!project) return { error: 'Project not found.' };

  // Only the caller's own passkey: someone else's is treated as unknown.
  const passkey = await prisma.passkey.findFirst({ where: { id: response.id, userId: user.id } });
  if (!passkey) return { error: NOT_CHECKED };

  const { rpID, origin } = relyingParty();
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: response as unknown as AuthenticationResponseJSON,
      expectedChallenge: (challenge) =>
        consumeChallenge({ userId: user.id, challenge, purpose: approvalPurpose(project.id, commit) }),
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: passkey.id,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
        transports: passkey.transports,
      },
      requireUserVerification: true,
    });
  } catch {
    return { error: NOT_CHECKED };
  }
  if (!verification.verified) return { error: NOT_CHECKED };

  await prisma.passkey.update({
    where: { id: passkey.id },
    data: { counter: BigInt(verification.authenticationInfo.newCounter), lastUsedAt: new Date() },
  });

  // One approval per commit: if someone approved it first, theirs stands.
  const approval = await prisma.reviewApproval.upsert({
    where: { projectId_commitSha: { projectId: project.id, commitSha: commit } },
    create: { projectId: project.id, commitSha: commit, approvedById: user.id, passkeyId: passkey.id },
    update: {},
    select: { createdAt: true, approvedBy: { select: { name: true, email: true } } },
  });
  revalidatePath('/approvals');
  return { approvedBy: approval.approvedBy.name ?? approval.approvedBy.email ?? 'unknown', approvedAt: approval.createdAt };
}
