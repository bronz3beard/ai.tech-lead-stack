/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({ prisma: { apiToken: { findUnique: jest.fn() } } }));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { hashApiToken } from '../api-tokens';
import { projectWhereForCaller, resolveCaller, type Caller } from '../request-caller';

const findToken = prisma.apiToken.findUnique as jest.Mock;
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
  beforeEach(() => jest.clearAllMocks());

  it('returns the session user when no Authorization header is sent', async () => {
    session.mockResolvedValue({ user: owner });

    expect(await resolveCaller(request())).toEqual({ user: owner, token: null });
  });

  it("resolves a valid token to its user, looked up by the token's hash", async () => {
    findToken.mockResolvedValue(row());

    const caller = await resolveCaller(request(`Bearer ${TOKEN}`));

    expect(findToken.mock.calls[0][0].where).toEqual({ tokenHash: hashApiToken(TOKEN) });
    expect(caller).toEqual({ user: owner, token: { id: 't1', projectId: 'p1', scopes: ['NOTIFY_DEVS'] } });
  });

  it.each([`bearer ${TOKEN}`, `BEARER  ${TOKEN}`])('accepts the scheme in any case: %p', async (header) => {
    findToken.mockResolvedValue(row());

    expect(await resolveCaller(request(header))).not.toBeNull();
  });

  it.each([
    ['revoked', { revokedAt: new Date() }],
    ['expired', { expiresAt: new Date(Date.now() - 1) }],
  ])('refuses a %s token', async (_label, over) => {
    findToken.mockResolvedValue(row(over));

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toBeNull();
  });

  it('refuses an unknown token', async () => {
    findToken.mockResolvedValue(null);

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toBeNull();
  });

  it.each(['Basic abc', 'Bearer', 'Bearer not-a-tls-token', `Bearer ${TOKEN} extra`])(
    'refuses the header %p without looking anything up',
    async (header) => {
      expect(await resolveCaller(request(header))).toBeNull();
      expect(findToken).not.toHaveBeenCalled();
    },
  );

  it('lets a bad token decide even when a session cookie is also sent', async () => {
    session.mockResolvedValue({ user: owner });
    findToken.mockResolvedValue(null);

    expect(await resolveCaller(request(`Bearer ${TOKEN}`))).toBeNull();
    expect(session).not.toHaveBeenCalled();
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
    expect(projectWhereForCaller({ caller: tokenCaller, projectId: 'p1', scope: 'DESIGN_REVIEW_CREATE' })).toBeNull();
  });
});
