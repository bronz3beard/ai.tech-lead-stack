import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { buildEventData } from '@zenithfoundry/tech-lead-stack/telemetry-service';
import { normalizeProjectName } from '@zenithfoundry/tech-lead-stack/trace-utils';

// POST /api/events: what an agent may send, and the row the server writes for it.
// Who sent it (user, actor, origin, token), which of the user's projects it counts
// for, when, and the environment come from the server, never from the body.

const text = (max: number) => z.string().trim().min(1).max(max);
const tokenCount = z.number().int().min(0).max(100_000_000);
const MAX_METADATA_CHARS = 8_000;

/** Strict: a key the server stamps (actorType, userEmail, …) is refused, so a sender that tries is told. */
export const IngestEventSchema = z
  .object({
    /** The sender's id for this event. A retry sends the same id and is stored once. */
    eventId: z.uuid(),
    skillName: text(120),
    kind: z.enum(['skill_invocation', 'llm_generation', 'tool_call', 'loop_step']),
    projectName: z.string().max(200).optional(),
    model: text(120).optional(),
    agent: text(120).optional(),
    duration: z.number().min(0).max(86_400),
    status: z.enum(['SUCCESS', 'ERROR']),
    error: z.string().max(2_000).optional(),
    promptTokens: tokenCount.optional(),
    completionTokens: tokenCount.optional(),
    cacheReadTokens: tokenCount.optional(),
    cacheWriteTokens: tokenCount.optional(),
    reasoningTokens: tokenCount.optional(),
    usageFromProvider: z.boolean().optional(),
    sessionId: text(200).optional(),
    gitBranch: text(200).optional(),
    prNumber: z.number().int().positive().optional(),
    autonomy: z.enum(['DIRECTED', 'AUTONOMOUS']).optional(),
    loopRunId: text(200).optional(),
    loopPhase: text(40).optional(),
    teamRole: text(60).optional(),
    metadata: z
      .record(z.string(), z.unknown())
      .refine((m) => JSON.stringify(m).length <= MAX_METADATA_CHARS, 'metadata is over 8 KB')
      .optional(),
  })
  .strict();

export type IngestEvent = z.infer<typeof IngestEventSchema>;

// Metadata keys the server sets or derives. A sender's copy is dropped.
const SERVER_METADATA_KEYS = [
  'actorType',
  'origin',
  'environment',
  'userId',
  'userEmail',
  'projectName',
  'invalidModel',
  'pricingFallback',
  'modelLocation',
  'llmCall',
];

// normalizeProjectName maps these to the default project; an event without a real
// project name must not be charged to it.
const NO_PROJECT = ['', 'unknown', 'global', 'all'];

/**
 * The project an event counts for: the sender's project name only when it is one of
 * the user's projects. Any other name goes to `claimedProjectName`, which no project
 * dashboard reads, so a sender cannot put rows on someone else's project.
 */
export function resolveIngestProject(
  claimed: string | undefined,
  accessibleProjects: ReadonlySet<string>,
): { projectName: string | null; claimedProjectName: string | null } {
  if (claimed === undefined || NO_PROJECT.includes(claimed.trim().toLowerCase())) {
    return { projectName: null, claimedProjectName: null };
  }
  const normalized = normalizeProjectName(claimed);
  return accessibleProjects.has(normalized)
    ? { projectName: normalized, claimedProjectName: null }
    : { projectName: null, claimedProjectName: normalized };
}

/** The row for one event sent with an agent token. Pure, so every stamped field is unit-tested. */
export function stampIngestEvent({
  event,
  caller,
  accessibleProjects,
}: {
  event: IngestEvent;
  caller: { userId: string; userEmail: string | null | undefined; tokenId: string };
  /** Normalised names of the projects the token's user can access. */
  accessibleProjects: ReadonlySet<string>;
}): Prisma.AnalyticsEventUncheckedCreateInput {
  const { eventId, projectName: claimed, metadata = {}, ...fields } = event;
  const project = resolveIngestProject(claimed, accessibleProjects);
  const senderMetadata = Object.fromEntries(
    Object.entries(metadata).filter(([key]) => !SERVER_METADATA_KEYS.includes(key)),
  );
  const row = buildEventData({ ...fields, metadata: senderMetadata, userEmail: caller.userEmail ?? undefined });

  return {
    ...row,
    metadata: { ...row.metadata, projectName: project.projectName } as Prisma.InputJsonObject,
    projectName: project.projectName,
    claimedProjectName: project.claimedProjectName,
    userId: caller.userId,
    actorType: 'AGENT',
    origin: 'mcp',
    apiTokenId: caller.tokenId,
    clientEventId: eventId,
  };
}
