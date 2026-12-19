import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { NextResponse } from 'next/server';
import { type Caller, projectWhereForCaller } from '@/lib/request-caller';

const reviewChatSelect = {
  id: true,
  userId: true,
  projectId: true,
  metadata: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ReviewChat = { id: string; userId: string; projectId: string; metadata: unknown; createdAt: Date; updatedAt: Date };

/**
 * The review chat `sessionId` names, if this caller may read and update it, else the
 * response to send. A review belongs to the user who created it. An agent token also
 * needs the DESIGN_REVIEW_UPDATE scope for the review's project, and its user must
 * still have access to that project. A token that fails any check, including
 * another user's review, gets 404, the same answer as a review that does not exist,
 * so a token cannot learn which reviews exist (#243). A browser session keeps its
 * 403 for another user's review.
 */
export async function findReviewForCaller({
  caller,
  sessionId,
}: {
  caller: Caller;
  sessionId: string;
}): Promise<{ chat: ReviewChat } | { response: NextResponse }> {
  const notFound = { response: NextResponse.json({ message: 'Session not found.' }, { status: 404 }) };
  const chat = await prisma.chat.findUnique({ where: { id: sessionId }, select: reviewChatSelect });
  if (!chat) return notFound;

  if (caller.token) {
    if (chat.userId !== caller.user.id) return notFound;
    const where = projectWhereForCaller({ caller, projectId: chat.projectId, scope: 'DESIGN_REVIEW_UPDATE' });
    const project = where && (await prisma.project.findFirst({ where, select: { id: true } }));
    return project ? { chat } : notFound;
  }

  if (chat.userId !== caller.user.id) {
    return { response: NextResponse.json({ message: 'Access denied.' }, { status: 403 }) };
  }
  return { chat };
}
