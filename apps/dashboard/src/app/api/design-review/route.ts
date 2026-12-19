import { authOptions } from '@/lib/auth';
import { findReviewForCaller } from '@/lib/design-review-access';
import {
  GATE_IDS,
  GATE_STATUSES,
  REVIEW_STATUSES,
  ReviewSession,
  ReviewSessionMetadata,
} from '@/lib/design-review-types';
import { sendDiscordNotification } from '@/lib/notifications/discord-webhook';
import { callerErrorResponse, projectWhereForCaller, resolveCaller } from '@/lib/request-caller';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { z } from 'zod';

const OptionalLink = z.string().trim().max(2048).optional();

const CreateReviewSchema = z.object({
  projectId: z.string().min(1).max(64),
  component: z.string().trim().min(1).max(200),
  figmaUrl: OptionalLink,
  chromaticBuildUrl: OptionalLink,
  prUrl: OptionalLink,
  initiatedBy: z.enum(['PM', 'DESIGNER', 'DEVELOPER']).optional(),
});

// Fields left out stay as they are. `deletedAt: null` restores a deleted review.
const UpdateReviewSchema = z.object({
  sessionId: z.string().min(1).max(64),
  gateResults: z
    .array(
      z.object({
        id: z.enum(GATE_IDS),
        status: z.enum(GATE_STATUSES),
        notes: z.string().max(4000).optional(),
      })
    )
    .max(GATE_IDS.length)
    .optional(),
  alignmentScore: z.number().min(0).max(100).optional(),
  iteration: z.union([z.literal(1), z.literal(2)]).optional(),
  status: z.enum(REVIEW_STATUSES).optional(),
  chromaticBuildUrl: OptionalLink,
  deletedAt: z.iso.datetime().nullable().optional(),
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * @desc Safely casts a Chat.metadata Json value to ReviewSessionMetadata.
 * Returns null if the value is not a valid design review metadata object.
 */
function parseReviewMetadata(
  raw: unknown
): ReviewSessionMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.reviewType !== 'design-system-review') return null;
  return m as unknown as ReviewSessionMetadata;
}

/**
 * @desc Maps a Chat record + its metadata to the API-safe ReviewSession shape.
 */
function toReviewSession(chat: {
  id: string;
  projectId: string;
  createdAt: Date;
  updatedAt: Date;
  metadata: unknown;
}): ReviewSession | null {
  const meta = parseReviewMetadata(chat.metadata);
  if (!meta) return null;
  return {
    id: chat.id,
    component: meta.component,
    figmaUrl: meta.figmaUrl,
    chromaticBuildUrl: meta.chromaticBuildUrl,
    prUrl: meta.prUrl,
    initiatedBy: meta.initiatedBy || 'PM',
    iteration: meta.iteration,
    status: meta.status,
    alignmentScore: meta.alignmentScore,
    gateResults: meta.gateResults ?? [],
    projectId: chat.projectId,
    createdAt: chat.createdAt.toISOString(),
    updatedAt: chat.updatedAt.toISOString(),
    deletedAt: meta.deletedAt,
  };
}

// ─── GET /api/design-review?projectId=X ──────────────────────────────────────

/**
 * @desc Returns all design review sessions (Chat records tagged with
 * `reviewType: 'design-system-review'`) for the given project.
 */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get('projectId');

  if (!projectId) {
    return NextResponse.json(
      { message: 'projectId is required.' },
      { status: 400 }
    );
  }

  try {
    // Fetch all chats for this user+project, then discriminate by reviewType
    // in application code. Prisma v7's ChatWhereInput does not expose a
    // stable JSON path filter API — toReviewSession returns null for non-review
    // chats, so the filter below is the type-safe discriminator.
    const chats = await prisma.chat.findMany({
      where: {
        projectId,
        userId: session.user.id,
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        projectId: true,
        metadata: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const showDeleted = searchParams.get('showDeleted') === 'true';

    const sessions = chats
      .map(toReviewSession)
      .filter((s): s is ReviewSession => {
        if (!s) return false;
        // If showDeleted is false (default), hide items with deletedAt
        if (!showDeleted && s.deletedAt) return false;
        // If showDeleted is true, show everything (including deleted)
        return true;
      });

    return NextResponse.json({ sessions });
  } catch (error) {
    console.error('[design-review] GET error:', error);
    return NextResponse.json(
      { message: 'Internal server error.' },
      { status: 500 }
    );
  }
}

// ─── POST /api/design-review ──────────────────────────────────────────────────

/**
 * @desc Creates a new design review session. Internally this creates a Chat
 * record tagged with design-review metadata. Returns the new ReviewSession.
 *
 * Accepts a session or an agent token for the project with the
 * DESIGN_REVIEW_CREATE scope; either way the caller's user must have access to
 * the project, and the review belongs to that user. A project the caller cannot
 * use answers 404.
 *
 * @body `{ projectId, component, figmaUrl?, chromaticBuildUrl?, prUrl?, initiatedBy? }`
 */
export async function POST(req: Request) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);
  const { caller } = result;

  try {
    const parsed = CreateReviewSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'projectId and component are required.', errors: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const { projectId, component, figmaUrl, chromaticBuildUrl, prUrl, initiatedBy } = parsed.data;

    const where = projectWhereForCaller({ caller, projectId, scope: 'DESIGN_REVIEW_CREATE' });
    const project = where && (await prisma.project.findFirst({ where, select: { id: true } }));
    if (!project) {
      return NextResponse.json({ message: 'Project not found' }, { status: 404 });
    }

    const metadata: ReviewSessionMetadata = {
      reviewType: 'design-system-review',
      component,
      figmaUrl: figmaUrl || undefined,
      chromaticBuildUrl: chromaticBuildUrl || undefined,
      prUrl: prUrl || undefined,
      initiatedBy: initiatedBy || 'PM',
      iteration: 1,
      status: 'IN_PROGRESS',
      gateResults: [],
    };

    const chat = await prisma.chat.create({
      data: {
        userId: caller.user.id,
        projectId,
        title: `[DR] ${component}`,
        isCustomTitle: true,
        metadata: metadata as any,
      },
      select: {
        id: true,
        projectId: true,
        metadata: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const reviewSession = toReviewSession(chat);
    return NextResponse.json({ session: reviewSession }, { status: 201 });
  } catch (error) {
    console.error('[design-review] POST error:', error);
    return NextResponse.json(
      { message: 'Internal server error.' },
      { status: 500 }
    );
  }
}

// ─── PATCH /api/design-review ─────────────────────────────────────────────────

/**
 * @desc Updates the session metadata for a design review (iteration, status,
 * gate results, alignment score). Called by the AI skill after each gate via
 * a `sync_design_review_session` tool, and by the user via UI controls.
 *
 * Accepts a session or an agent token with the DESIGN_REVIEW_UPDATE scope for the
 * review's project (#243); see findReviewForCaller for who may update which review.
 *
 * @body `{ sessionId, gateResults?, alignmentScore?, iteration?, status?, chromaticBuildUrl?, deletedAt? }`
 */
export async function PATCH(req: Request) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);

  try {
    const parsed = UpdateReviewSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { message: 'sessionId is required, and every other field must be valid.', errors: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const {
      sessionId,
      gateResults,
      alignmentScore,
      iteration,
      status: reviewStatus,
      chromaticBuildUrl,
      deletedAt,
    } = parsed.data;

    const found = await findReviewForCaller({ caller: result.caller, sessionId });
    if ('response' in found) return found.response;
    const { chat } = found;

    const currentMeta = parseReviewMetadata(chat.metadata);
    if (!currentMeta) {
      return NextResponse.json(
        { message: 'Chat is not a design review session.' },
        { status: 400 }
      );
    }

    // Merge — only update fields that were explicitly provided
    const updatedMeta: ReviewSessionMetadata = {
      ...currentMeta,
      ...(gateResults !== undefined && { gateResults }),
      ...(alignmentScore !== undefined && { alignmentScore }),
      ...(iteration !== undefined && { iteration }),
      ...(reviewStatus !== undefined && { status: reviewStatus }),
      ...(chromaticBuildUrl !== undefined && { chromaticBuildUrl }),
      ...(deletedAt !== undefined && { deletedAt: deletedAt ?? undefined }),
    };

    const updatedChat = await prisma.chat.update({
      where: { id: sessionId },
      data: { metadata: updatedMeta as any },
      include: { project: true },
    });

    const sessionData = toReviewSession(updatedChat);

    // If status just changed to READY_FOR_DESIGNER_GATE, fire the webhook
    if (
      reviewStatus === 'READY_FOR_DESIGNER_GATE' &&
      currentMeta.status !== 'READY_FOR_DESIGNER_GATE'
    ) {
      const projectSettings = updatedChat.project.settings as { discordWebhookUrl?: string } | null;
      const webhookUrl = projectSettings?.discordWebhookUrl;

      if (webhookUrl) {
        // Fire-and-forget Discord webhook
        const discordPayload = {
          content: `🎨 **Design Review Ready**\nThe AI Tech-Lead has approved the implementation for **${updatedMeta.component}** (Iteration ${updatedMeta.iteration}). Final designer approval is required.`,
          embeds: [
            {
              title: "Review Session Dashboard",
              url: `${process.env.NEXTAUTH_URL}/design-review?projectId=${updatedChat.projectId}`,
              color: 3447003,
              fields: [
                {
                  name: "Alignment Score",
                  value: `${updatedMeta.alignmentScore ?? 0}%`,
                  inline: true,
                },
                {
                  name: "Chromatic URL",
                  value: updatedMeta.chromaticBuildUrl ? `[View Build](${updatedMeta.chromaticBuildUrl})` : "Not provided",
                  inline: true,
                }
              ]
            }
          ]
        };

        // Fire-and-forget; the sender refuses a URL that is not a Discord webhook and logs failures.
        void sendDiscordNotification(discordPayload, webhookUrl);
      }
    }

    return NextResponse.json({ session: sessionData });
  } catch (error) {
    console.error('[design-review] PATCH error:', error);
    return NextResponse.json(
      { message: 'Internal server error.' },
      { status: 500 }
    );
  }
}

// ─── DELETE /api/design-review?sessionId=X ────────────────────────────────────

/**
 * @desc Performs a soft delete on a design review session by setting `deletedAt`
 * in the metadata.
 */
export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const sessionId = searchParams.get('sessionId');

  if (!sessionId) {
    return NextResponse.json(
      { message: 'sessionId is required.' },
      { status: 400 }
    );
  }

  try {
    const chat = await prisma.chat.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, metadata: true },
    });

    if (!chat) {
      return NextResponse.json({ message: 'Session not found.' }, { status: 404 });
    }

    if (chat.userId !== session.user.id) {
      return NextResponse.json({ message: 'Access denied.' }, { status: 403 });
    }

    const currentMeta = parseReviewMetadata(chat.metadata);
    if (!currentMeta) {
      return NextResponse.json(
        { message: 'Chat is not a design review session.' },
        { status: 400 }
      );
    }

    const updatedMeta: ReviewSessionMetadata = {
      ...currentMeta,
      deletedAt: new Date().toISOString(),
    };

    await prisma.chat.update({
      where: { id: sessionId },
      data: { metadata: updatedMeta as any },
    });

    return NextResponse.json({ message: 'Session soft-deleted.' });
  } catch (error) {
    console.error('[design-review] DELETE error:', error);
    return NextResponse.json(
      { message: 'Internal server error.' },
      { status: 500 }
    );
  }
}
