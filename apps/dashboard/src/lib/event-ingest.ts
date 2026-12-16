import type { Prisma } from '@prisma/client';
import type { IngestEvent, McpMethod } from '@zenithfoundry/tech-lead-stack/ingest-event';
import { buildEventData } from '@zenithfoundry/tech-lead-stack/telemetry-service';
import { normalizeProjectName } from '@zenithfoundry/tech-lead-stack/trace-utils';

// POST /api/events: the row the server writes for one event an agent sent. The
// body's schema is shared with the sender (IngestEventSchema in core). Who sent it
// (user, actor, origin, token), which of the user's projects it counts for, when,
// and the environment come from the server, never from the body.

export { IngestEventSchema } from '@zenithfoundry/tech-lead-stack/ingest-event';

/**
 * Who started the work. `user`: the person picked the slash command, so the editor
 * sent `prompts/get` (MCP prompts are user-controlled; the model cannot send it).
 * `unverified`: a tool call that a launcher file says a person started, which no
 * one can check. `agent`: any other tool call.
 */
export type InvokedBy = 'user' | 'agent' | 'unverified';

export function invokedByFor({ mcpMethod, claimedUser }: { mcpMethod: McpMethod; claimedUser?: boolean }): InvokedBy {
  if (mcpMethod === 'prompts/get') return 'user';
  return claimedUser ? 'unverified' : 'agent';
}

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
  const { eventId, mcpMethod, claimedUser, projectName: claimed, metadata = {}, ...fields } = event;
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
    // The agent runs the work either way; invokedBy says who started it.
    actorType: 'AGENT',
    origin: 'mcp',
    mcpMethod,
    invokedBy: invokedByFor({ mcpMethod, claimedUser }),
    apiTokenId: caller.tokenId,
    clientEventId: eventId,
  };
}
