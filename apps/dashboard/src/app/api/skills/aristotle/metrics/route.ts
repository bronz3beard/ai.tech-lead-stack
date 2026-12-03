import { authOptions } from '@/lib/auth';
import { summarizeSessions } from '@/lib/aristotle/session-metrics';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Newest sessions read per request; the summary says when it was capped. */
const METRICS_SESSION_LIMIT = 1000;

/**
 * Usefulness and rule-keeping numbers for the Aristotle skill. An admin sees
 * every user's sessions; everyone else sees only their own.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const scope = session.user.role === 'ADMIN' ? 'all-users' : 'own';
  const sessions = await prisma.maieuticSession.findMany({
    where: scope === 'own' ? { userId: session.user.id } : {},
    orderBy: { updatedAt: 'desc' },
    take: METRICS_SESSION_LIMIT,
    select: {
      outcome: true,
      turns: {
        select: { role: true, violations: true, directAnswerRequest: true },
      },
    },
  });

  return NextResponse.json({
    scope,
    capped: sessions.length === METRICS_SESSION_LIMIT,
    metrics: summarizeSessions(sessions),
  });
}
