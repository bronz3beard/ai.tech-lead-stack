import type { Prisma } from '@prisma/client';
import { checkCountedMetadata, type IngestEvent, type McpMethod } from '@zenithfoundry/tech-lead-stack/ingest-event';
import { buildEventData } from '@zenithfoundry/tech-lead-stack/telemetry-service';
import { projectNameOrNull } from '@zenithfoundry/tech-lead-stack/trace-utils';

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
export const INVOKED_BY = ['user', 'agent', 'unverified'] as const;
export type InvokedBy = (typeof INVOKED_BY)[number];

export function invokedByFor({ mcpMethod, claimedUser }: { mcpMethod: McpMethod; claimedUser?: boolean }): InvokedBy {
  if (mcpMethod === 'prompts/get') return 'user';
  return claimedUser ? 'unverified' : 'agent';
}

// Metadata keys the server sets or derives. A sender's copy is dropped.
const SERVER_METADATA_KEYS = [
  'actorType',
  'origin',
  'domain',
  'environment',
  'userId',
  'userEmail',
  'projectName',
  'invalidModel',
  'pricingFallback',
  'modelLocation',
  'llmCall',
  'droppedMetadata',
];

/**
 * The project an event counts for: the sender's project name only when it is one of
 * the user's projects. Any other name goes to `claimedProjectName`, which no project
 * dashboard reads, so a sender cannot put rows on someone else's project.
 */
export function resolveIngestProject(
  claimed: string | undefined,
  accessibleProjects: ReadonlySet<string>,
): { projectName: string | null; claimedProjectName: string | null } {
  // An event without a real project name is not charged to the default project.
  const normalized = projectNameOrNull(claimed);
  if (normalized === null) return { projectName: null, claimedProjectName: null };
  return accessibleProjects.has(normalized)
    ? { projectName: normalized, claimedProjectName: null }
    : { projectName: null, claimedProjectName: normalized };
}

/**
 * A slash command (prompt) already hands the agent its skill. When the agent then loads
 * the same skill with `get_skills` anyway, that is not a second run, so it is not stored
 * (owner's rule, 2026-12-16). The match uses only what the server stamped: the same
 * user, the same skill, and a stored prompt at most this long before, by the server's clock.
 */
export const PROMPT_ECHO_WINDOW_MS = 30_000;

/** Where to look for the prompt this row echoes, or null when the row can't be an echo. */
export function promptEchoFilter({
  row,
  now,
}: {
  row: Prisma.AnalyticsEventUncheckedCreateInput;
  now: Date;
}): Prisma.AnalyticsEventWhereInput | null {
  if (row.mcpMethod !== 'tools/call' || row.kind !== 'skill_invocation') return null;
  if (!row.userId || !row.skillName) return null;
  return {
    userId: row.userId,
    skillName: row.skillName,
    kind: 'skill_invocation',
    mcpMethod: 'prompts/get',
    createdAt: { gte: new Date(now.getTime() - PROMPT_ECHO_WINDOW_MS) },
  };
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
  // A counted key with a value no real step could have is dropped, and named in
  // droppedMetadata; the event is still stored.
  const checked = checkCountedMetadata(
    Object.fromEntries(Object.entries(metadata).filter(([key]) => !SERVER_METADATA_KEYS.includes(key))),
  );
  const senderMetadata = checked.dropped.length
    ? { ...checked.metadata, droppedMetadata: checked.dropped }
    : checked.metadata;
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
