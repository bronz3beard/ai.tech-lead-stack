'use server';

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { authOptions } from '@/lib/auth';
import { consumeChallenge, isRecentSignIn, relyingParty, saveChallenge } from '@/lib/passkeys';

// Each action is its own POST endpoint, so each one checks the session itself.

const SIGN_IN_AGAIN = 'For your safety, sign out and sign in again, then add the passkey within 15 minutes.';

const LIST_FIELDS = { id: true, name: true, deviceType: true, backedUp: true, createdAt: true, lastUsedAt: true } as const;

export type PasskeyListItem = {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
};

async function requireUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error('Unauthorized');
  return session.user;
}

/** Step 1 of adding a passkey: the options the browser needs. Needs a recent sign-in. */
export async function startPasskeyRegistration(): Promise<{ options: PublicKeyCredentialCreationOptionsJSON } | { error: string }> {
  const user = await requireUser();
  if (!isRecentSignIn(user.signedInAt)) return { error: SIGN_IN_AGAIN };

  const { rpID, rpName } = relyingParty();
  const existing = await prisma.passkey.findMany({ where: { userId: user.id }, select: { id: true, transports: true } });
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email ?? user.id,
    userDisplayName: user.name ?? undefined,
    // The account id is a random cuid, not personal data; the same id for every
    // passkey lets the device recognise one person with several passkeys.
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  await saveChallenge({ userId: user.id, challenge: options.challenge, purpose: 'register' });
  return { options };
}

const FinishSchema = z.object({
  name: z.string().trim().min(1).max(60),
  // Checked in full by verifyRegistrationResponse; this only rejects junk early.
  response: z.looseObject({ id: z.string().min(1), type: z.literal('public-key') }),
});

/** Step 2 of adding a passkey: checks the browser's answer and saves the passkey. */
export async function finishPasskeyRegistration(input: unknown): Promise<{ item: PasskeyListItem } | { error: string }> {
  const user = await requireUser();
  if (!isRecentSignIn(user.signedInAt)) return { error: SIGN_IN_AGAIN };

  const parsed = FinishSchema.safeParse(input);
  if (!parsed.success) return { error: 'Give the passkey a name (up to 60 characters).' };

  const { rpID, origin } = relyingParty();
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: parsed.data.response as unknown as RegistrationResponseJSON,
      expectedChallenge: (challenge) => consumeChallenge({ userId: user.id, challenge, purpose: 'register' }),
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    return { error: 'The passkey could not be checked. Try again.' };
  }
  if (!verification.verified) return { error: 'The passkey could not be checked. Try again.' };

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const item = await prisma.passkey.create({
    data: {
      id: credential.id,
      userId: user.id,
      name: parsed.data.name,
      publicKey: Buffer.from(credential.publicKey),
      counter: BigInt(credential.counter),
      transports: credential.transports ?? [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
    },
    select: LIST_FIELDS,
  });
  revalidatePath('/settings');
  return { item };
}

/** The caller's own passkeys. Never the public key. */
export async function listPasskeys(): Promise<PasskeyListItem[]> {
  const user = await requireUser();
  return prisma.passkey.findMany({ where: { userId: user.id }, select: LIST_FIELDS, orderBy: { createdAt: 'desc' } });
}

/** Removes one of the caller's own passkeys, for example one on a lost device. */
export async function removePasskey(id: unknown): Promise<{ ok: true } | { error: string }> {
  const user = await requireUser();
  if (typeof id !== 'string' || !id) return { error: 'Passkey not found.' };

  const { count } = await prisma.passkey.deleteMany({ where: { id, userId: user.id } });
  if (count === 0) return { error: 'Passkey not found.' };
  revalidatePath('/settings');
  return { ok: true };
}
