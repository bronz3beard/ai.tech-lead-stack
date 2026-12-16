import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { z } from 'zod';
import { encrypt } from '@zenithfoundry/tech-lead-stack/crypto';
import { isSuperUser } from '@/lib/access';
import { isDiscordWebhookUrl } from '@/lib/notifications/discord-webhook';
import { callerErrorResponse, projectWhereForCaller, resolveCaller } from '@/lib/request-caller';

const DiscordWebhookUrlSchema = z.union([
  z.string().refine(isDiscordWebhookUrl, { message: 'Must be a Discord webhook URL (https://discord.com/api/webhooks/...).' }),
  z.literal(''),
]);

const UpdateProjectSettingsSchema = z.object({
  settings: z.object({
    discordWebhookUrl: DiscordWebhookUrlSchema.optional(),
    discordDevWebhookUrl: DiscordWebhookUrlSchema.optional(),
    designSystemPath: z.union([
      z.string().refine((val) => val === '' || (!val.startsWith('/') && !val.startsWith('~') && !val.match(/^[A-Z]:\\/i)), {
        message: 'designSystemPath must be a relative path from the project root (e.g. "libs/gilly-ui/src/components").',
      }),
      z.literal(''),
    ]).optional(),
    figmaApiKey: z.union([z.string(), z.literal('')]).optional(),
    chromaticApiKey: z.union([z.string(), z.literal('')]).optional(),
    clickupApiKey: z.union([z.string(), z.literal('')]).optional(),
    encryptedEnvVars: z.union([z.string(), z.literal('')]).optional(),
  }),
});

/**
 * @desc Reads the one setting agents need, `designSystemPath`; never a webhook URL or
 *       a key. Accepts a session with project access, or an agent token for this
 *       project with the PROJECT_SETTINGS_READ scope. A project the caller cannot
 *       read answers 404, so IDs cannot be probed.
 * @returns 200 { designSystemPath: string | null }
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);

  const { id: projectId } = await params;
  const where = projectWhereForCaller({ caller: result.caller, projectId, scope: 'PROJECT_SETTINGS_READ' });
  const project = where && (await prisma.project.findFirst({ where, select: { settings: true } }));
  if (!project) {
    return NextResponse.json({ message: 'Project not found' }, { status: 404 });
  }

  const { designSystemPath } = (project.settings ?? {}) as { designSystemPath?: unknown };
  return NextResponse.json({ designSystemPath: typeof designSystemPath === 'string' ? designSystemPath : null });
}

/**
 * @desc Updates the integration settings for a project.
 * Only the project owner (ownerId) may update settings.
 *
 * @param req Body: { settings: { discordWebhookUrl?, discordDevWebhookUrl?, designSystemPath?, figmaApiKey?, chromaticApiKey?, clickupApiKey?, encryptedEnvVars? } }
 * @returns 200 { project: { id, settings } }
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { id: projectId } = await params;

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) {
    return NextResponse.json({ message: 'Project not found' }, { status: 404 });
  }

  const isSuper = isSuperUser(session.user.email);
  if (project.ownerId !== session.user.id && !isSuper) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const body: unknown = await req.json();
  const parsed = UpdateProjectSettingsSchema.safeParse(body);
  if (!parsed.success) {
    // The form shows only `message`, so name each field: a webhook URL saved before
    // the Discord-only rule now fails here until it is replaced or cleared.
    const fields = parsed.error.issues.map((issue) => `${String(issue.path.at(-1) ?? 'body')}: ${issue.message}`);
    return NextResponse.json(
      { message: `Invalid request. ${fields.join(' ')}`, errors: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Deep-merge new settings into existing settings JSON
  // Empty strings are treated as deletions (the key is removed from the JSON)
  const existingSettings = (project.settings ?? {}) as Record<string, unknown>;
  const { 
    discordWebhookUrl, 
    discordDevWebhookUrl, 
    designSystemPath,
    figmaApiKey,
    chromaticApiKey,
    clickupApiKey,
    encryptedEnvVars
  } = parsed.data.settings;
  const newSettings = {
    ...existingSettings,
    ...(discordWebhookUrl !== ''
      ? { discordWebhookUrl }
      : { discordWebhookUrl: undefined }),
    ...(discordDevWebhookUrl !== ''
      ? { discordDevWebhookUrl }
      : { discordDevWebhookUrl: undefined }),
    ...(designSystemPath !== ''
      ? { designSystemPath }
      : { designSystemPath: undefined }),
    ...(figmaApiKey && figmaApiKey !== '********'
      ? { figmaApiKey: encrypt(figmaApiKey) }
      : figmaApiKey === '' ? { figmaApiKey: undefined } : {}),
    ...(chromaticApiKey && chromaticApiKey !== '********'
      ? { chromaticApiKey: encrypt(chromaticApiKey) }
      : chromaticApiKey === '' ? { chromaticApiKey: undefined } : {}),
    ...(clickupApiKey && clickupApiKey !== '********'
      ? { clickupApiKey: encrypt(clickupApiKey) }
      : clickupApiKey === '' ? { clickupApiKey: undefined } : {}),
    ...(encryptedEnvVars && encryptedEnvVars !== '********'
      ? { encryptedEnvVars: encrypt(encryptedEnvVars) }
      : encryptedEnvVars === '' ? { encryptedEnvVars: undefined } : {}),
  };

  const updated = await prisma.project.update({
    where: { id: projectId },
    data: { settings: newSettings },
    select: { id: true, name: true, settings: true },
  });

  // Mask sensitive keys in the response
  const sanitizedSettings = {
    ...(updated.settings as Record<string, unknown>),
    figmaApiKey: (updated.settings as any)?.figmaApiKey ? '********' : undefined,
    chromaticApiKey: (updated.settings as any)?.chromaticApiKey ? '********' : undefined,
    clickupApiKey: (updated.settings as any)?.clickupApiKey ? '********' : undefined,
    encryptedEnvVars: (updated.settings as any)?.encryptedEnvVars ? '********' : undefined,
  };

  return NextResponse.json({ 
    project: { 
      ...updated, 
      settings: sanitizedSettings 
    } 
  });
}
