import { NextResponse } from 'next/server';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { normalizeProjectName } from '@zenithfoundry/tech-lead-stack/trace-utils';
import { getProjectAccessFilter } from '@/lib/access';
import { IngestEventSchema, promptEchoFilter, stampIngestEvent } from '@/legacy/lib/event-ingest';
import { callerErrorResponse, resolveCaller } from '@/lib/request-caller';

/**
 * @desc Checks an agent token for `tech-lead-stack doctor` and stores nothing.
 * @returns 204 the token may send events · 401 · 403 (a session, or no EVENTS_WRITE) · 429
 */
export async function GET(req: Request) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);
  if (!result.caller.token?.scopes.includes('EVENTS_WRITE')) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }
  return new NextResponse(null, { status: 204 });
}

/**
 * @desc Stores one usage event sent by an agent (the MCP server) with an agent token
 *       that has the EVENTS_WRITE scope. The server stamps who sent it: actor AGENT,
 *       origin `mcp`, the token's user and the token itself. The event counts for a
 *       project only if the user can access it (see resolveIngestProject). Browser
 *       sessions get 403: the dashboard writes its own rows server-side.
 * @returns 201 { id } stored · 200 { duplicate: true } this token already sent this
 *          eventId · 200 { ignored: 'follows-prompt' } a get_skills load of the skill
 *          the user picked as a slash command up to 30 s before (promptEchoFilter) ·
 *          400 invalid body · 401 · 403 · 429 (Retry-After) · 503 not stored, retry
 *          with the same eventId
 */
export async function POST(req: Request) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);

  const { user, token } = result.caller;
  if (!token?.scopes.includes('EVENTS_WRITE')) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid request: the body is not JSON.' }, { status: 400 });
  }
  const parsed = IngestEventSchema.safeParse(body);
  if (!parsed.success) {
    // Name the fields, never echo their values.
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || 'body');
    return NextResponse.json({ message: `Invalid request: ${fields.join(', ')}.` }, { status: 400 });
  }

  try {
    const projects = await prisma.project.findMany({ where: getProjectAccessFilter(user), select: { name: true } });
    const data = stampIngestEvent({
      event: parsed.data,
      caller: { userId: user.id, userEmail: user.email, tokenId: token.id },
      accessibleProjects: new Set(projects.map((p) => normalizeProjectName(p.name))),
    });
    const echo = promptEchoFilter({ row: data, now: new Date() });
    if (echo && (await prisma.analyticsEvent.findFirst({ where: echo, select: { id: true } }))) {
      return NextResponse.json({ ignored: 'follows-prompt' }, { status: 200 });
    }
    const row = await prisma.analyticsEvent.create({ data, select: { id: true } });
    return NextResponse.json({ id: row.id }, { status: 201 });
  } catch (error) {
    // A retry of an event this token already stored: (apiTokenId, clientEventId) is unique.
    if ((error as { code?: string }).code === 'P2002') {
      return NextResponse.json({ duplicate: true }, { status: 200 });
    }
    console.error('[events] Failed to store an event:', error);
    return NextResponse.json({ message: 'Event not stored. Retry with the same eventId.' }, { status: 503 });
  }
}
