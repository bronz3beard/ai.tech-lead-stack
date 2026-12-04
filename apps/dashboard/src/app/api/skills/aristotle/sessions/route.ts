import { authOptions } from '@/lib/auth';
import { OUTCOMES } from '@/lib/aristotle/session-metrics';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const SESSION_LIST_LIMIT = 50;

const SessionIdSchema = z.string().min(1).max(64);

const RateSessionSchema = z.object({
  sessionId: SessionIdSchema,
  outcome: z.enum(OUTCOMES),
});

/**
 * Without `sessionId`: the caller's sessions, newest first.
 * With `sessionId`: that session's messages, if the caller owns it.
 */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const rawSessionId = new URL(req.url).searchParams.get('sessionId');
  if (rawSessionId === null) {
    const sessions = await prisma.maieuticSession.findMany({
      where: { userId: session.user.id },
      orderBy: { updatedAt: 'desc' },
      take: SESSION_LIST_LIMIT,
      select: { id: true, title: true, outcome: true, updatedAt: true },
    });
    return NextResponse.json({ sessions });
  }

  const sessionId = SessionIdSchema.safeParse(rawSessionId);
  if (!sessionId.success) {
    return NextResponse.json({ message: 'Invalid sessionId' }, { status: 400 });
  }

  const found = await prisma.maieuticSession.findFirst({
    where: { id: sessionId.data, userId: session.user.id },
    select: {
      outcome: true,
      turns: {
        orderBy: { createdAt: 'asc' },
        select: { id: true, role: true, content: true },
      },
    },
  });
  if (!found) {
    return NextResponse.json({ message: 'Session not found.' }, { status: 404 });
  }

  return NextResponse.json({
    outcome: found.outcome,
    messages: found.turns.map((turn) => ({
      id: turn.id,
      role: turn.role,
      parts: [{ type: 'text', text: turn.content }],
    })),
  });
}

/** Records the user's own verdict on one of their sessions. */
export async function PATCH(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const parsed = RateSessionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { message: 'Invalid request body', errors: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { count } = await prisma.maieuticSession.updateMany({
    where: { id: parsed.data.sessionId, userId: session.user.id },
    data: { outcome: parsed.data.outcome },
  });
  if (count === 0) {
    return NextResponse.json({ message: 'Session not found.' }, { status: 404 });
  }

  return NextResponse.json({ outcome: parsed.data.outcome });
}

/**
 * Deletes one of the caller's sessions and, by cascade, every message in it.
 * The session's usage rows (tokens, cost, rule counts) hold no conversation
 * text and are kept, so spend totals do not change.
 */
export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const sessionId = SessionIdSchema.safeParse(
    new URL(req.url).searchParams.get('sessionId')
  );
  if (!sessionId.success) {
    return NextResponse.json({ message: 'Invalid sessionId' }, { status: 400 });
  }

  const { count } = await prisma.maieuticSession.deleteMany({
    where: { id: sessionId.data, userId: session.user.id },
  });
  if (count === 0) {
    return NextResponse.json({ message: 'Session not found.' }, { status: 404 });
  }

  return NextResponse.json({ deleted: sessionId.data });
}
