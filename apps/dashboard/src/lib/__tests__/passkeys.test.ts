/**
 * @jest-environment node
 */
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { passkeyChallenge: { create: jest.fn(), deleteMany: jest.fn() } },
}));

import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { consumeChallenge, isRecentSignIn, RECENT_SIGN_IN_MS, relyingParty, saveChallenge } from '../passkeys';

const db = prisma as unknown as { passkeyChallenge: { create: jest.Mock; deleteMany: jest.Mock } };

beforeEach(() => jest.clearAllMocks());

describe('relyingParty', () => {
  it('takes the domain and origin from NEXTAUTH_URL', () => {
    expect(relyingParty({ NEXTAUTH_URL: 'https://tls.example.com/app' })).toMatchObject({
      rpID: 'tls.example.com',
      origin: 'https://tls.example.com',
    });
  });

  it.each([[{}], [{ NEXTAUTH_URL: 'not a url' }]])('fails loudly without a usable address (%j)', (env) => {
    expect(() => relyingParty(env)).toThrow(/NEXTAUTH_URL/);
  });
});

describe('isRecentSignIn', () => {
  const now = 10_000_000;

  it.each([
    ['a sign-in a minute ago', now - 60_000, true],
    ['a sign-in at the limit', now - RECENT_SIGN_IN_MS, true],
    ['an old sign-in', now - RECENT_SIGN_IN_MS - 1, false],
    ['a session with no sign-in time', undefined, false],
    ['a time in the future', now + 1, false],
  ])('%s → %s', (_label, signedInAt, expected) => {
    expect(isRecentSignIn(signedInAt, now)).toBe(expected);
  });
});

describe('challenges', () => {
  const input = { userId: 'me', challenge: 'c1', purpose: 'register' as const };

  it('saves a challenge with an expiry and clears expired ones', async () => {
    await saveChallenge(input);

    expect(db.passkeyChallenge.deleteMany).toHaveBeenCalledWith({ where: { userId: 'me', expiresAt: { lt: expect.any(Date) } } });
    const { data } = db.passkeyChallenge.create.mock.calls[0][0];
    expect(data).toMatchObject(input);
    expect(data.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('accepts a challenge once, matching person, purpose and expiry', async () => {
    db.passkeyChallenge.deleteMany.mockResolvedValueOnce({ count: 1 });

    expect(await consumeChallenge(input)).toBe(true);
    expect(db.passkeyChallenge.deleteMany).toHaveBeenCalledWith({
      where: { ...input, expiresAt: { gt: expect.any(Date) } },
    });
  });

  it('refuses a challenge that is unknown, used, expired or for someone else', async () => {
    db.passkeyChallenge.deleteMany.mockResolvedValueOnce({ count: 0 });

    expect(await consumeChallenge(input)).toBe(false);
  });
});
