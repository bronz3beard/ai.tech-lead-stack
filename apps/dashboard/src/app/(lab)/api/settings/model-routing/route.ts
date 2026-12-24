import { withLab } from '@/lab/with-lab';
import { authOptions } from '@/lib/auth';
import { Prisma } from '@prisma/client';
import { ModelRoutingSchema } from '@zenithfoundry/tech-lead-stack/ai/model-routing-schema';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { z } from 'zod';

const UpdateSchema = z.strictObject({
  /** The provider whose saved key the web app uses by default. */
  preferredModel: z.enum(['gemini', 'claude', 'openai', 'jules']).optional(),
  modelRouting: ModelRoutingSchema.optional(),
});

const unauthorized = () =>
  Response.json({ message: 'Unauthorized' }, { status: 401 });

/** The user's settings JSON, and the models in it. */
async function savedModels(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { settings: true },
  });
  const settings = (user?.settings ?? {}) as Record<string, unknown>;
  const modelRouting = (settings.modelRouting ?? {}) as Record<string, string>;
  return { settings, modelRouting };
}

export const GET = withLab(async () => {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return unauthorized();

  const { modelRouting } = await savedModels(session.user.id);
  return Response.json({ modelRouting });
});

export const PATCH = withLab(async (req: Request) => {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return unauthorized();

  const parsed = UpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { message: 'Invalid request body', errors: z.flattenError(parsed.error) },
      { status: 400 }
    );
  }

  const { preferredModel } = parsed.data;
  const saved = await savedModels(session.user.id);
  const modelRouting = { ...saved.modelRouting, ...parsed.data.modelRouting };
  await prisma.user.update({
    where: { id: session.user.id },
    data: {
      ...(preferredModel && { preferredModel }),
      ...(parsed.data.modelRouting && {
        settings: { ...saved.settings, modelRouting } as Prisma.InputJsonValue,
      }),
    },
  });
  return Response.json({ modelRouting });
});
