import { findReviewForCaller } from '@/lib/design-review-access';
import { ReviewSession, ReviewSessionMetadata } from '@/lib/design-review-types';
import { callerErrorResponse, resolveCaller } from '@/lib/request-caller';
import { NextResponse } from 'next/server';

/**
 * @desc GET /api/design-review/session/[sessionId]
 * Returns the ReviewSession for a single session by Chat ID.
 *
 * Accepts a session or an agent token with the DESIGN_REVIEW_UPDATE scope for the
 * review's project (#243); see findReviewForCaller for who may read which review.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const result = await resolveCaller(req);
  if (!result.ok) return callerErrorResponse(result);

  const { sessionId } = await params;

  try {
    const found = await findReviewForCaller({ caller: result.caller, sessionId });
    if ('response' in found) return found.response;
    const { chat } = found;

    const meta = chat.metadata as unknown as ReviewSessionMetadata | null;
    if (!meta || meta.reviewType !== 'design-system-review') {
      return NextResponse.json(
        { message: 'Chat is not a design review session.' },
        { status: 400 }
      );
    }

    const reviewSession: ReviewSession = {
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

    return NextResponse.json({ session: reviewSession });
  } catch (error) {
    console.error('[design-review/session] GET error:', error);
    return NextResponse.json(
      { message: 'Internal server error.' },
      { status: 500 }
    );
  }
}
