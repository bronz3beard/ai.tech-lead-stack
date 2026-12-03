import { authOptions } from '@/lib/auth';
import {
  ARISTOTLE_SKILL_NAME,
  loadAristotleSkill,
} from '@/lib/aristotle/skill';
import {
  createModel,
  modelLocation,
  providerOf,
  webSearchTools,
} from '@zenithfoundry/tech-lead-stack/ai/model-registry';
import {
  analyzeAssistantTurn,
  isDirectAnswerRequest,
  TURN_MODES,
  type SearchSource,
  type TurnMode,
} from '@zenithfoundry/tech-lead-stack/aristotle/turn-analysis';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { telemetryService } from '@zenithfoundry/tech-lead-stack/telemetry-service';
import type { User } from '@prisma/client';
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  type LanguageModel,
  type ModelMessage,
  type UIMessageStreamWriter,
} from 'ai';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getErrorMessage, initializeModel } from '../../../chat/utils';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const MAX_MESSAGE_CHARS = 20_000;
const TITLE_CHARS = 60;

const TextPartSchema = z.object({ type: z.literal('text'), text: z.string() });

/**
 * Only the newest user message is read from the request. Earlier turns come
 * from the database, so a client cannot rewrite what the model said before.
 */
const ChatRequestSchema = z.object({
  sessionId: z.string().min(1).max(64).nullish(),
  messages: z
    .array(
      z.object({
        role: z.string(),
        parts: z.array(z.looseObject({ type: z.string() })).default([]),
      })
    )
    .min(1),
});

function lastUserText(
  messages: z.infer<typeof ChatRequestSchema>['messages']
): string {
  const last = messages[messages.length - 1];
  if (last.role !== 'user') return '';
  return last.parts
    .map((part) => TextPartSchema.safeParse(part))
    .flatMap((parsed) => (parsed.success ? [parsed.data.text] : []))
    .join('\n\n')
    .trim();
}

function isTurnMode(value: string | null): value is TurnMode {
  return TURN_MODES.some((mode) => mode === value);
}

/**
 * The model for this page. ARISTOTLE_MODEL pins one model for every user (the
 * floor the eval was passed with); unset, the user's own preferred model is
 * used, as in Agent Chat. A pinned local model (LOCAL_MODEL_NAME, served at
 * LOCAL_MODEL_ENDPOINT) needs no key, so it bypasses the per-user key lookup.
 */
async function resolveModel(
  user: User
): Promise<{ model: LanguageModel; modelId: string }> {
  const pinned = process.env.ARISTOTLE_MODEL?.trim() || undefined;
  const model =
    pinned && providerOf(pinned) === 'local'
      ? createModel(pinned, '')
      : await initializeModel(user, pinned);
  return { model, modelId: typeof model === 'string' ? model : model.modelId };
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const parsed = ChatRequestSchema.safeParse(
    await req.json().catch(() => null)
  );
  if (!parsed.success) {
    return NextResponse.json(
      { message: 'Invalid request body', errors: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userText = lastUserText(parsed.data.messages);
  if (!userText || userText.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json(
      {
        message: `The last message must be a user message of 1 to ${MAX_MESSAGE_CHARS} characters.`,
      },
      { status: 400 }
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
  });
  if (!user) {
    return NextResponse.json({ message: 'User not found.' }, { status: 404 });
  }

  // A session id is only honoured for its owner.
  const requestedId = parsed.data.sessionId;
  const existing = requestedId
    ? await prisma.maieuticSession.findFirst({
        where: { id: requestedId, userId: user.id },
        include: { turns: { orderBy: { createdAt: 'asc' } } },
      })
    : null;
  if (requestedId && !existing) {
    return NextResponse.json({ message: 'Session not found.' }, { status: 404 });
  }

  const sessionId =
    existing?.id ??
    (
      await prisma.maieuticSession.create({
        data: { userId: user.id, title: userText.slice(0, TITLE_CHARS) },
      })
    ).id;
  const priorTurns = existing?.turns ?? [];

  await prisma.maieuticTurn.create({
    data: {
      sessionId,
      role: 'user',
      content: userText,
      directAnswerRequest: isDirectAnswerRequest(userText),
    },
  });

  const history: ModelMessage[] = [
    ...priorTurns.map(
      (turn): ModelMessage =>
        turn.role === 'assistant'
          ? { role: 'assistant', content: turn.content }
          : { role: 'user', content: turn.content }
    ),
    { role: 'user', content: userText },
  ];
  const userTurns = [
    ...priorTurns.filter((turn) => turn.role === 'user').map((t) => t.content),
    userText,
  ];
  const priorModes = priorTurns
    .map((turn) => turn.mode)
    .filter((mode) => isTurnMode(mode));

  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: async ({ writer }: { writer: UIMessageStreamWriter }) => {
        // Sent first so the client can attach follow-ups to this session.
        writer.write({
          type: 'data-custom',
          id: 'session-id',
          data: { sessionId },
        });

        const startedAt = Date.now();
        let modelId: string | undefined;

        try {
          const resolved = await resolveModel(user);
          modelId = resolved.modelId;

          // The skill is advisory: this route never gives the model anything
          // that can read or change the user's files. The one optional tool is
          // the vendor's own web search (ARISTOTLE_WEB_SEARCH="true"), which
          // the vendor runs and bills to the same key; a local model has none.
          const searchTools =
            process.env.ARISTOTLE_WEB_SEARCH === 'true'
              ? webSearchTools(resolved.modelId)
              : null;

          const result = streamText({
            model: resolved.model,
            system: await loadAristotleSkill({ webSearch: searchTools !== null }),
            messages: history,
            ...(searchTools && { tools: searchTools }),
          });
          // Keeps the model call running if the browser goes away, so the
          // reply is still stored and shows up when the session is reopened.
          void result.consumeStream();
          writer.merge(result.toUIMessageStream());

          const reply = await result.text;
          const searchSources: SearchSource[] = searchTools
            ? (await result.sources).flatMap((source) =>
                source.sourceType === 'url'
                  ? [{ url: source.url, title: source.title }]
                  : []
              )
            : [];
          const analysis = analyzeAssistantTurn({
            reply,
            userTurns,
            priorModes,
            searchSources,
          });
          const location = modelLocation(resolved.modelId);

          await prisma.maieuticTurn.create({
            data: {
              sessionId,
              role: 'assistant',
              content: reply,
              mode: analysis.mode,
              rung: analysis.rung,
              questionCount: analysis.questionCount,
              violations: analysis.violations,
              model: resolved.modelId,
              modelLocation: location,
            },
          });
          // Moves the session to the top of the user's list.
          await prisma.maieuticSession.update({
            where: { id: sessionId },
            data: { updatedAt: new Date() },
          });

          const usage = await result.usage;
          telemetryService
            .recordEvent({
              skillName: ARISTOTLE_SKILL_NAME,
              kind: 'llm_generation',
              sessionId,
              model: modelId,
              agent: 'aristotle-web',
              duration: (Date.now() - startedAt) / 1000,
              status: 'SUCCESS',
              promptTokens: usage.inputTokens,
              completionTokens: usage.outputTokens,
              cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens,
              cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
              reasoningTokens: usage.outputTokenDetails?.reasoningTokens,
              usageFromProvider: true,
              userEmail: user.email ?? undefined,
              // The telemetry service adds `modelLocation` (local | cloud) to
              // every row's metadata from the model id.
              metadata: {
                source: 'aristotle-web',
                mode: analysis.mode,
                violations: analysis.violations,
                webSearch: searchTools !== null,
                searchSources: searchSources.length,
              },
              actorType: 'HUMAN',
              autonomy: 'DIRECTED',
            })
            .catch((err) =>
              console.error('[aristotle] Telemetry failed:', err)
            );

          writer.write({
            type: 'data-custom',
            id: 'final-status',
            data: { status: 'DONE' },
          });
        } catch (err) {
          const message = getErrorMessage(err);
          console.error('[aristotle] Reply failed:', message);

          telemetryService
            .recordEvent({
              skillName: ARISTOTLE_SKILL_NAME,
              kind: 'llm_generation',
              sessionId,
              model: modelId,
              agent: 'aristotle-web',
              duration: (Date.now() - startedAt) / 1000,
              status: 'ERROR',
              error: message.slice(0, 500),
              userEmail: user.email ?? undefined,
              metadata: { source: 'aristotle-web' },
              actorType: 'HUMAN',
              autonomy: 'DIRECTED',
            })
            .catch((logErr) =>
              console.error('[aristotle] Telemetry failed:', logErr)
            );

          writer.write({
            type: 'data-custom',
            id: 'error',
            data: { error: `Aristotle could not reply: ${message}` },
          });
        }
      },
    }),
  });
}
