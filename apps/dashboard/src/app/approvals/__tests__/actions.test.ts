/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
}));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findMany: jest.fn() },
    passkey: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    passkeyChallenge: { create: jest.fn(), deleteMany: jest.fn() },
    reviewApproval: { upsert: jest.fn() },
  },
}));

import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { finishApproval, startApproval } from '../actions';

const db = prisma as unknown as {
  project: { findMany: jest.Mock };
  passkey: { findMany: jest.Mock; findFirst: jest.Mock; update: jest.Mock };
  passkeyChallenge: { create: jest.Mock; deleteMany: jest.Mock };
  reviewApproval: { upsert: jest.Mock };
};
const verify = verifyAuthenticationResponse as jest.Mock;
const SHA = 'c'.repeat(40);
const target = { project: 'Alpha', commit: SHA };
const finishInput = { ...target, response: { id: 'cred1', type: 'public-key', response: {} } };
const passkey = { id: 'cred1', userId: 'me', publicKey: Buffer.from([1, 2]), counter: BigInt(4), transports: ['internal'] };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'https://tls.example.com';
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
  db.project.findMany.mockResolvedValue([{ id: 'p1', name: 'Alpha', githubFullName: null }]);
  db.passkey.findMany.mockResolvedValue([{ id: 'cred1', transports: ['internal'] }]);
  db.passkey.findFirst.mockResolvedValue(passkey);
  db.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 });
  db.reviewApproval.upsert.mockResolvedValue({ createdAt: new Date('2026-12-19T10:00:00Z'), approvedBy: { name: 'Me', email: null } });
});

describe('startApproval', () => {
  it('refuses a caller who is not signed in (agent tokens never have a session)', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    await expect(startApproval(target)).rejects.toThrow('Unauthorized');
  });

  it.each([
    ['a project the person cannot access', { ...target, project: 'Secret' }, 'Project not found.'],
    ['a short commit id', { ...target, commit: 'abc' }, 'This link has no valid project and commit.'],
  ])('refuses %s', async (_label, input, error) => {
    expect(await startApproval(input)).toEqual({ error });
    expect(generateAuthenticationOptions).not.toHaveBeenCalled();
  });

  it('asks the person to add a passkey first', async () => {
    db.passkey.findMany.mockResolvedValue([]);

    expect(await startApproval(target)).toHaveProperty('error', expect.stringMatching(/Settings → Passkeys/));
  });

  it('offers only their own passkeys, requires the device check, and ties the challenge to this commit', async () => {
    (generateAuthenticationOptions as jest.Mock).mockResolvedValue({ challenge: 'ch1' });

    expect(await startApproval(target)).toEqual({ options: { challenge: 'ch1' } });
    expect(db.passkey.findMany.mock.calls[0][0].where).toEqual({ userId: 'me' });
    expect(generateAuthenticationOptions).toHaveBeenCalledWith(
      expect.objectContaining({ rpID: 'tls.example.com', userVerification: 'required' })
    );
    expect(db.passkeyChallenge.create.mock.calls[0][0].data).toMatchObject({ challenge: 'ch1', purpose: `approve:p1:${SHA}` });
  });
});

describe('finishApproval', () => {
  it('refuses someone else’s passkey without checking it', async () => {
    db.passkey.findFirst.mockResolvedValue(null);

    expect(await finishApproval(finishInput)).toHaveProperty('error');
    expect(db.passkey.findFirst.mock.calls[0][0].where).toEqual({ id: 'cred1', userId: 'me' });
    expect(verify).not.toHaveBeenCalled();
    expect(db.reviewApproval.upsert).not.toHaveBeenCalled();
  });

  it('checks the answer against this site, the stored key, the device check and a challenge for this commit', async () => {
    verify.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 5 } });

    await finishApproval(finishInput);

    const args = verify.mock.calls[0][0];
    expect(args).toMatchObject({
      expectedOrigin: 'https://tls.example.com',
      expectedRPID: 'tls.example.com',
      requireUserVerification: true,
      credential: { id: 'cred1', counter: 4, transports: ['internal'] },
    });
    expect(await args.expectedChallenge('ch1')).toBe(true);
    expect(db.passkeyChallenge.deleteMany.mock.calls[0][0].where).toMatchObject({ challenge: 'ch1', purpose: `approve:p1:${SHA}` });
  });

  it('records the approval for this person, project and commit, and stores the new counter', async () => {
    verify.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 5 } });

    expect(await finishApproval(finishInput)).toEqual({ approvedBy: 'Me', approvedAt: new Date('2026-12-19T10:00:00Z') });
    expect(db.passkey.update.mock.calls[0][0].data).toMatchObject({ counter: BigInt(5) });
    expect(db.reviewApproval.upsert.mock.calls[0][0]).toMatchObject({
      where: { projectId_commitSha: { projectId: 'p1', commitSha: SHA } },
      create: { projectId: 'p1', commitSha: SHA, approvedById: 'me', passkeyId: 'cred1' },
    });
    // An existing approval is never overwritten: the first approver stands.
    expect(db.reviewApproval.upsert.mock.calls[0][0].update).toEqual({});
  });

  it.each([
    ['a failed check', () => verify.mockResolvedValue({ verified: false })],
    ['a check that throws (wrong site, used or other-commit challenge, replayed counter)', () => verify.mockRejectedValue(new Error('bad'))],
  ])('approves nothing after %s', async (_label, arrange) => {
    arrange();

    expect(await finishApproval(finishInput)).toHaveProperty('error');
    expect(db.reviewApproval.upsert).not.toHaveBeenCalled();
    expect(db.passkey.update).not.toHaveBeenCalled();
  });
});
