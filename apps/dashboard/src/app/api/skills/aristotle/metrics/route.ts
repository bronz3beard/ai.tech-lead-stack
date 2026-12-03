import { authOptions } from '@/lib/auth';
import { loadAristotleMetrics } from '@/lib/aristotle/metrics-loader';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Usefulness and rule-keeping numbers for the Aristotle skill, split by where
 * the model ran (local or cloud) and by surface (web page or editor). An admin
 * sees every user's sessions; everyone else sees only their own.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.json(
    await loadAristotleMetrics({
      userId: session.user.id,
      allUsers: session.user.role === 'ADMIN',
    })
  );
}
