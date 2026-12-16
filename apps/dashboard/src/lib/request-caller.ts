import type { ApiTokenScope, Prisma } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getProjectAccessFilter } from '@/lib/access';
import { API_TOKEN_PREFIX, hashApiToken } from '@/lib/api-tokens';
import { authOptions } from '@/lib/auth';

export type Caller = {
  user: { id: string; role: string; email?: string | null };
  /** Set when the caller signed in with an agent token rather than a browser session. */
  token: { id: string; projectId: string; scopes: ApiTokenScope[] } | null;
};

export type CallerResult =
  | { ok: true; caller: Caller }
  | { ok: false; status: 401 }
  | { ok: false; status: 429; retryAfterSeconds: number };

const UNAUTHORIZED = { ok: false, status: 401 } as const;

/**
 * Who is calling: a browser session, or an agent token sent as
 * `Authorization: Bearer tls_…`. When that header is present it decides alone, so a
 * bad token is refused even alongside a session cookie. A refusal never says which
 * check failed.
 */
export async function resolveCaller(req: Request): Promise<CallerResult> {
  const header = req.headers.get('authorization');
  if (header !== null) {
    // The scheme is case-insensitive (RFC 7235); RFC 6750 separates it from the token with spaces.
    const match = /^Bearer +(\S+)$/i.exec(header.trim());
    return match ? resolveToken(match[1]) : UNAUTHORIZED;
  }

  const session = await getServerSession(authOptions);
  return session?.user?.id ? { ok: true, caller: { user: session.user, token: null } } : UNAUTHORIZED;
}

/** The response for a refused caller: 401, or 429 with `Retry-After` in seconds. */
export function callerErrorResponse(result: Exclude<CallerResult, { ok: true }>): NextResponse {
  if (result.status === 429) {
    return NextResponse.json(
      { message: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(result.retryAfterSeconds) } },
    );
  }
  return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
}

async function resolveToken(token: string): Promise<CallerResult> {
  if (!token.startsWith(API_TOKEN_PREFIX)) return UNAUTHORIZED;

  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(token) },
    select: {
      id: true,
      projectId: true,
      scopes: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { id: true, role: true, email: true } },
    },
  });
  if (!row || row.revokedAt !== null || row.expiresAt <= new Date()) return UNAUTHORIZED;

  return { ok: true, caller: { user: row.user, token: { id: row.id, projectId: row.projectId, scopes: row.scopes } } };
}

/**
 * The `where` that finds `projectId` only if this caller may use it for `scope`, or
 * null when a token is for another project or lacks the scope. A session needs no
 * scope. Both always need project access, so a token stops working the moment its
 * user loses access. Routes answer 404 for null and for no row alike.
 */
export function projectWhereForCaller({
  caller,
  projectId,
  scope,
}: {
  caller: Caller;
  projectId: string;
  scope: ApiTokenScope;
}): Prisma.ProjectWhereInput | null {
  if (caller.token && (caller.token.projectId !== projectId || !caller.token.scopes.includes(scope))) {
    return null;
  }
  return { id: projectId, ...getProjectAccessFilter(caller.user) };
}
