/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({ prisma: { apiToken: { findUnique: jest.fn() }, $queryRaw: jest.fn() } }));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { hashApiToken } from '../api-tokens';
import {
  API_TOKEN_RATE_LIMIT,
  callerErrorResponse,
  projectWhereForCaller,
  resolveCaller,
  type Caller,
} from '../request-caller';

const findToken = prisma.apiToken.findUnique as jest.Mock;
const countCall = prisma.$queryRaw as jest.Mock;
const UNAUTHORIZED = { ok: false, status: 401 };
const session = getServerSession as jest.Mock;
const owner = { id: 'u1', role: 'DEVELOPER', email: 'u1@example.com' };
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const request = (authorization?: string) =>
  new Request('https://dashboard.example/api/x', { headers: authorization ? { authorization } : {} });
const row = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  projectId: 'p1',
  scopes: ['NOTIFY_DEVS'],
  expiresAt: new Date(Date.now() + 60_000),
  revokedAt: null,
  user: owner,
  ...over,
});

describe('resolveCaller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    countCall.mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
  });

  it('returns the session user when no Authorization header is sent', async () => {
    session.mockResolvedValue({ user: owner });

    expect(await resolveCaller(request())).toEqual({ ok: true, caller: { user: owner, token: null } });
    expect(countCall).not.toHaveBeenCalled();
  });

  it("resolves a valid token to its user, looked up by the token's hash", async () => {
    findToken.mockResolvedValue(row());

    const result = await resolveCaller(request(`Bearer ${TOKEN}`));

    expect(findToken.mock.calls[0][0].where).toEqual({ tokenHash: hashApiToken(TOKEN) });
    expect(result).toEqual({
      ok: true,
      caller: { user: owner, token: { id: 't1', projectId: 'p1', scopes: ['NOTIFY_DEVS'] } },
    });
  });

  it.each([`bearer ${TOKEN}`, `BEARER  ${TOKEN}`])('accepts the scheme in any case: %p', async (header) => {
    findToken.mockResolvedValue(row());

    expect(await resolveCaller(request(header))).toMatchObject({ ok: true });
  });

  it.each([
    ['revoked', { revokedAt: new Date() }],
    ['expired', { expiresAt: new Date(Date.now() - 1) }],
  ])('refuses a %s token', async (_label, over) => {
    findToken.mockResolvedValue(row(over));

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toEqual(UNAUTHORIZED);
    expect(countCall).not.toHaveBeenCalled();
  });

  it('refuses an unknown token', async () => {
    findToken.mockResolvedValue(null);

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toEqual(UNAUTHORIZED);
  });

  it.each(['Basic abc', 'Bearer', 'Bearer not-a-tls-token', `Bearer ${TOKEN} extra`])(
    'refuses the header %p without looking anything up',
    async (header) => {
      expect(await resolveCaller(request(header))).toEqual(UNAUTHORIZED);
      expect(findToken).not.toHaveBeenCalled();
    },
  );

  it('lets a bad token decide even when a session cookie is also sent', async () => {
    session.mockResolvedValue({ user: owner });
    findToken.mockResolvedValue(null);

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toEqual(UNAUTHORIZED);
    expect(session).not.toHaveBeenCalled();
  });

  it('accepts the call that reaches the limit', async () => {
    findToken.mockResolvedValue(row());
    countCall.mockResolvedValue([{ windowCount: API_TOKEN_RATE_LIMIT, retryAfter: 5 }]);

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toMatchObject({ ok: true });
  });

  it('refuses the call past the limit with the seconds until the window resets', async () => {
    findToken.mockResolvedValue(row());
    countCall.mockResolvedValue([{ windowCount: API_TOKEN_RATE_LIMIT + 1, retryAfter: 17 }]);

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toEqual({ ok: false, status: 429, retryAfterSeconds: 17 });
  });

  it("counts the call against the token's own row", async () => {
    findToken.mockResolvedValue(row());

    await resolveCaller(request(`Bearer ${TOKEN}`));

    expect(countCall).toHaveBeenCalledTimes(1);
    expect(countCall.mock.calls[0].slice(1)).toContain('t1');
  });
});

describe('callerErrorResponse', () => {
  it('answers 401 without saying why', async () => {
    const res = callerErrorResponse({ ok: false, status: 401 });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'Unauthorized' });
  });

  it('answers 429 with Retry-After in seconds', () => {
    const res = callerErrorResponse({ ok: false, status: 429, retryAfterSeconds: 17 });

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('17');
  });
});

describe('projectWhereForCaller', () => {
  const access = { OR: [{ ownerId: 'u1' }, { accessGrants: { some: { userId: 'u1' } } }] };
  const tokenCaller: Caller = { user: owner, token: { id: 't1', projectId: 'p1', scopes: ['NOTIFY_DEVS'] } };

  it('requires project access for a session, whatever the scope', () => {
    const where = projectWhereForCaller({ caller: { user: owner, token: null }, projectId: 'p1', scope: 'NOTIFY_DEVS' });

    expect(where).toEqual({ id: 'p1', ...access });
  });

  it("requires the token's project, its scope and the user's access", () => {
    expect(projectWhereForCaller({ caller: tokenCaller, projectId: 'p1', scope: 'NOTIFY_DEVS' })).toEqual({
      id: 'p1',
      ...access,
    });
  });

  it('refuses a token for another project', () => {
    expect(projectWhereForCaller({ caller: tokenCaller, projectId: 'p2', scope: 'NOTIFY_DEVS' })).toBeNull();
  });

  it('refuses a token without the scope', () => {
    expect(projectWhereForCaller({ caller: tokenCaller, projectId: 'p1', scope: 'PROJECT_SETTINGS_READ' })).toBeNull();
  });
});
