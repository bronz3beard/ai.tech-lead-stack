'use server';

import { ApiTokenScope } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getProjectAccessFilter } from '@/lib/access';
import { API_TOKEN_EXPIRY_DAYS } from '@/lib/api-token-options';
import { generateApiToken } from '@/lib/api-tokens';
import { authOptions } from '@/lib/auth';

// Each action is its own POST endpoint, so each one checks the session itself.

const DAY_MS = 24 * 60 * 60 * 1000;

const CreateApiTokenSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(ApiTokenScope)).min(1),
  expiresInDays: z.number().refine((days) => (API_TOKEN_EXPIRY_DAYS as readonly number[]).includes(days)),
});

// What the list shows: never the hash.
const LIST_FIELDS = {
  id: true,
  name: true,
  prefix: true,
  scopes: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  project: { select: { id: true, name: true } },
} as const;

export type ApiTokenListItem = {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiTokenScope[];
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
  project: { id: string; name: string };
};

export type CreateApiTokenResult = { token: string; item: ApiTokenListItem } | { error: string };

/** Creates a token for one project the caller can access. The plaintext is returned here only, once. */
export async function createApiToken(input: unknown): Promise<CreateApiTokenResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error('Unauthorized');

  const parsed = CreateApiTokenSchema.safeParse(input);
  if (!parsed.success) return { error: 'Give the token a name, a project, at least one scope and an expiry.' };
  const { projectId, name, scopes, expiresInDays } = parsed.data;

  const project = await prisma.project.findFirst({
    where: { id: projectId, ...getProjectAccessFilter(session.user) },
    select: { id: true },
  });
  if (!project) return { error: 'Project not found.' };

  const { token, tokenHash, prefix } = generateApiToken();
  const item = await prisma.apiToken.create({
    data: {
      userId: session.user.id,
      projectId,
      name,
      tokenHash,
      prefix,
      scopes: [...new Set(scopes)],
      expiresAt: new Date(Date.now() + expiresInDays * DAY_MS),
    },
    select: LIST_FIELDS,
  });

  revalidatePath('/settings');
  return { token, item };
}

/** The caller's own tokens that are not revoked, newest first. Expired ones stay listed so they can be revoked. */
export async function listApiTokens(): Promise<ApiTokenListItem[]> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error('Unauthorized');

  return prisma.apiToken.findMany({
    where: { userId: session.user.id, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: LIST_FIELDS,
  });
}

/** Revokes one of the caller's own tokens. False when there was no such active token. */
export async function revokeApiToken(id: unknown): Promise<boolean> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error('Unauthorized');

  const parsed = z.string().min(1).safeParse(id);
  if (!parsed.success) return false;

  const { count } = await prisma.apiToken.updateMany({
    where: { id: parsed.data, userId: session.user.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  revalidatePath('/settings');
  return count === 1;
}
