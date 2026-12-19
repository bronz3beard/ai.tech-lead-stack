/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@simplewebauthn/server', () => ({
  generateRegistrationOptions: jest.fn(),
  verifyRegistrationResponse: jest.fn(),
}));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    passkey: { findMany: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    passkeyChallenge: { create: jest.fn(), deleteMany: jest.fn() },
  },
}));

import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server';
import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { finishPasskeyRegistration, listPasskeys, removePasskey, startPasskeyRegistration } from '../passkey-actions';

const db = prisma as unknown as {
  passkey: { findMany: jest.Mock; create: jest.Mock; deleteMany: jest.Mock };
  passkeyChallenge: { create: jest.Mock; deleteMany: jest.Mock };
};
const verify = verifyRegistrationResponse as jest.Mock;
const signedIn = (signedInAt?: number) =>
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com', signedInAt } });
const finishInput = { name: 'Laptop', response: { id: 'cred1', type: 'public-key', response: {} } };
const registrationInfo = {
  credential: { id: 'cred1', publicKey: new Uint8Array([1, 2]), counter: 0, transports: ['internal'] },
  credentialDeviceType: 'multiDevice',
  credentialBackedUp: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'https://tls.example.com';
  signedIn(Date.now());
  db.passkey.findMany.mockResolvedValue([]);
  db.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 });
});

describe('startPasskeyRegistration', () => {
  it('refuses a caller who is not signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    await expect(startPasskeyRegistration()).rejects.toThrow('Unauthorized');
  });

  it.each([['an old sign-in', Date.now() - 60 * 60 * 1000], ['a session with no sign-in time', undefined]])(
    'asks for a fresh sign-in after %s',
    async (_label, signedInAt) => {
      signedIn(signedInAt);

      expect(await startPasskeyRegistration()).toHaveProperty('error', expect.stringMatching(/sign in again/));
      expect(generateRegistrationOptions).not.toHaveBeenCalled();
    }
  );

  it('requires user verification, skips existing passkeys and saves the challenge', async () => {
    db.passkey.findMany.mockResolvedValue([{ id: 'old', transports: ['usb'] }]);
    (generateRegistrationOptions as jest.Mock).mockResolvedValue({ challenge: 'c1' });

    expect(await startPasskeyRegistration()).toEqual({ options: { challenge: 'c1' } });
    expect(generateRegistrationOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        rpID: 'tls.example.com',
        excludeCredentials: [{ id: 'old', transports: ['usb'] }],
        authenticatorSelection: expect.objectContaining({ userVerification: 'required' }),
      })
    );
    expect(db.passkeyChallenge.create.mock.calls[0][0].data).toMatchObject({ userId: 'me', challenge: 'c1', purpose: 'register' });
  });
});

describe('finishPasskeyRegistration', () => {
  it('asks for a fresh sign-in before saving anything', async () => {
    signedIn(undefined);

    expect(await finishPasskeyRegistration(finishInput)).toHaveProperty('error');
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects a blank name without checking the passkey', async () => {
    expect(await finishPasskeyRegistration({ ...finishInput, name: ' ' })).toHaveProperty('error');
    expect(verify).not.toHaveBeenCalled();
  });

  it('checks the answer against this site, a one-time register challenge and user verification', async () => {
    verify.mockResolvedValue({ verified: true, registrationInfo });
    db.passkey.create.mockResolvedValue({ id: 'cred1' });

    await finishPasskeyRegistration(finishInput);

    const args = verify.mock.calls[0][0];
    expect(args).toMatchObject({ expectedOrigin: 'https://tls.example.com', expectedRPID: 'tls.example.com', requireUserVerification: true });
    expect(await args.expectedChallenge('c1')).toBe(true);
    expect(db.passkeyChallenge.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'me', challenge: 'c1', purpose: 'register', expiresAt: { gt: expect.any(Date) } },
    });
  });

  it('saves the verified passkey to the caller only', async () => {
    verify.mockResolvedValue({ verified: true, registrationInfo });
    db.passkey.create.mockResolvedValue({ id: 'cred1', name: 'Laptop' });

    expect(await finishPasskeyRegistration(finishInput)).toEqual({ item: { id: 'cred1', name: 'Laptop' } });
    expect(db.passkey.create.mock.calls[0][0].data).toMatchObject({
      id: 'cred1',
      userId: 'me',
      name: 'Laptop',
      counter: BigInt(0),
      transports: ['internal'],
      backedUp: true,
    });
  });

  it.each([
    ['a failed check', () => verify.mockResolvedValue({ verified: false })],
    ['a check that throws (wrong site, used challenge)', () => verify.mockRejectedValue(new Error('bad'))],
  ])('saves nothing after %s', async (_label, arrange) => {
    arrange();

    expect(await finishPasskeyRegistration(finishInput)).toHaveProperty('error');
    expect(db.passkey.create).not.toHaveBeenCalled();
  });
});

describe('listPasskeys and removePasskey', () => {
  it('lists only the caller’s passkeys, without the public key', async () => {
    await listPasskeys();

    const args = db.passkey.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: 'me' });
    expect(args.select).not.toHaveProperty('publicKey');
  });

  it('removes only the caller’s own passkey', async () => {
    db.passkey.deleteMany.mockResolvedValue({ count: 0 });

    expect(await removePasskey('someone-elses')).toEqual({ error: 'Passkey not found.' });
    expect(db.passkey.deleteMany).toHaveBeenCalledWith({ where: { id: 'someone-elses', userId: 'me' } });
  });
});
