/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findFirst: jest.fn() },
    apiToken: { create: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { hashApiToken } from '@/lib/api-tokens';
import { createApiToken, listApiTokens, revokeApiToken } from '../api-token-actions';

const db = prisma as unknown as {
  project: { findFirst: jest.Mock };
  apiToken: { create: jest.Mock; findMany: jest.Mock; updateMany: jest.Mock };
};
const input = { projectId: 'p1', name: 'ui-spec agent', scopes: ['EVENTS_WRITE', 'EVENTS_WRITE'], expiresInDays: 90 };

beforeEach(() => {
  jest.clearAllMocks();
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
});

describe('createApiToken', () => {
  it('refuses a caller who is not signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    await expect(createApiToken(input)).rejects.toThrow('Unauthorized');
  });

  it.each([
    ['no scope', { scopes: [] }],
    ['an unknown scope', { scopes: ['ADMIN'] }],
    ['an expiry that is not offered', { expiresInDays: 10_000 }],
    ['a blank name', { name: '   ' }],
  ])('rejects %s without writing', async (_label, over) => {
    expect(await createApiToken({ ...input, ...over })).toHaveProperty('error');
    expect(db.apiToken.create).not.toHaveBeenCalled();
  });

  it('refuses a project the caller cannot access', async () => {
    db.project.findFirst.mockResolvedValue(null);

    expect(await createApiToken(input)).toEqual({ error: 'Project not found.' });
    expect(db.project.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'p1', OR: expect.any(Array) });
    expect(db.apiToken.create).not.toHaveBeenCalled();
  });

  it('stores only the hash and returns the token once', async () => {
    db.project.findFirst.mockResolvedValue({ id: 'p1' });
    db.apiToken.create.mockResolvedValue({ id: 't1' });

    const result = await createApiToken(input);
    const { data, select } = db.apiToken.create.mock.calls[0][0];

    if (!('token' in result)) throw new Error('expected a token');
    expect(data.tokenHash).toBe(hashApiToken(result.token));
    expect(JSON.stringify(data)).not.toContain(result.token);
    expect(data).toMatchObject({ userId: 'me', projectId: 'p1', scopes: ['EVENTS_WRITE'] });
    expect(data.expiresAt.getTime() - Date.now()).toBeGreaterThan(89 * 24 * 3600 * 1000);
    expect(select).not.toHaveProperty('tokenHash');
  });
});

describe('listApiTokens', () => {
  it("lists only the caller's active tokens, never their hashes", async () => {
    db.apiToken.findMany.mockResolvedValue([]);

    await listApiTokens();
    const query = db.apiToken.findMany.mock.calls[0][0];

    expect(query.where).toEqual({ userId: 'me', revokedAt: null });
    expect(query.select).not.toHaveProperty('tokenHash');
  });
});

describe('revokeApiToken', () => {
  it("revokes only the caller's own token", async () => {
    db.apiToken.updateMany.mockResolvedValue({ count: 1 });

    expect(await revokeApiToken('t1')).toBe(true);
    expect(db.apiToken.updateMany.mock.calls[0][0].where).toEqual({ id: 't1', userId: 'me', revokedAt: null });
  });

  it("answers false for another user's token, which the filter never matches", async () => {
    db.apiToken.updateMany.mockResolvedValue({ count: 0 });

    expect(await revokeApiToken('someone-elses')).toBe(false);
  });

  it('refuses a caller who is not signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    await expect(revokeApiToken('t1')).rejects.toThrow('Unauthorized');
    expect(db.apiToken.updateMany).not.toHaveBeenCalled();
  });
});
