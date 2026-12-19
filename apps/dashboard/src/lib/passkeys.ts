import { prisma } from '@zenithfoundry/tech-lead-stack/db';

/**
 * What a passkey challenge is for. A challenge made for one purpose is refused for any
 * other; an approval's purpose names its project and commit (see approvalPurpose).
 */
export type PasskeyPurpose = 'register' | `approve:${string}:${string}`;

/** A challenge must be answered within this time. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** Adding a passkey needs a sign-in no older than this, so a stolen session alone cannot add one. */
export const RECENT_SIGN_IN_MS = 15 * 60 * 1000;

/**
 * The site passkeys belong to, from NEXTAUTH_URL. Browsers tie a passkey to this
 * domain, so a passkey made on one site never works on another (preview deploys
 * included). Fails loudly when it is missing: a wrong value would make every
 * passkey unusable.
 */
export function relyingParty(env: { NEXTAUTH_URL?: string } = process.env): { rpID: string; rpName: string; origin: string } {
  const raw = env.NEXTAUTH_URL;
  if (!raw) throw new Error('Passkeys need NEXTAUTH_URL, the address people open the web app at.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('NEXTAUTH_URL is not a valid address, so passkeys cannot work.');
  }
  return { rpID: url.hostname, rpName: 'Tech-Lead Stack', origin: url.origin };
}

/** True when the person signed in (not just refreshed the session) within RECENT_SIGN_IN_MS. */
export function isRecentSignIn(signedInAt: number | undefined, now = Date.now()): boolean {
  return typeof signedInAt === 'number' && now - signedInAt >= 0 && now - signedInAt <= RECENT_SIGN_IN_MS;
}

/** Stores a new challenge and clears this person's expired ones. */
export async function saveChallenge(input: { userId: string; challenge: string; purpose: PasskeyPurpose }): Promise<void> {
  const now = new Date();
  await prisma.passkeyChallenge.deleteMany({ where: { userId: input.userId, expiresAt: { lt: now } } });
  await prisma.passkeyChallenge.create({
    data: { ...input, expiresAt: new Date(now.getTime() + PASSKEY_CHALLENGE_TTL_MS) },
  });
}

/**
 * Uses up a challenge: true only if it was issued to this person, for this
 * purpose, and has not expired or been used. The delete is the check, so two
 * answers to one challenge cannot both pass.
 */
export async function consumeChallenge(input: { userId: string; challenge: string; purpose: PasskeyPurpose }): Promise<boolean> {
  const { count } = await prisma.passkeyChallenge.deleteMany({
    where: { ...input, expiresAt: { gt: new Date() } },
  });
  return count === 1;
}
