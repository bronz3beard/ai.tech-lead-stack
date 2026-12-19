import { z } from 'zod';
import { phaseEnum } from './skills/frontmatter-schema';
import type { RecordEventParams } from './telemetry-service';

// The body of POST /api/events: one usage event an agent's MCP server sends to the
// dashboard. One schema for both ends, so they cannot drift: the MCP server builds
// the body with toIngestEvent, the dashboard validates it with IngestEventSchema.
// Who sent it, which of the user's projects it counts for, when, and the
// environment are never in the body: the dashboard stamps them.

const text = (max: number) => z.string().trim().min(1).max(max);
// No single model call reads or writes 10 million tokens (the largest context
// windows hold about 2 million), so a bigger count is not a real one.
const tokenCount = z.number().int().min(0).max(10_000_000);
const MAX_METADATA_CHARS = 8_000;
const MAX_ERROR_CHARS = 2_000;

/** The MCP request that caused the event, as OpenTelemetry's `mcp.method.name` names it. */
export const McpMethodSchema = z.enum(['prompts/get', 'tools/call']);
export type McpMethod = z.infer<typeof McpMethodSchema>;

/** Strict: a key the server stamps (actorType, userEmail, …) is refused, so a sender that tries is told. */
export const IngestEventSchema = z
  .object({
    /** The sender's id for this event. A retry sends the same id and is stored once. */
    eventId: z.uuid(),
    /**
     * `prompts/get`: the user picked the slash command (MCP prompts are user-controlled).
     * `tools/call`: the model called a tool.
     */
    mcpMethod: McpMethodSchema,
    /** A launcher file told the agent a person started this tool call. The server cannot check it. */
    claimedUser: z.boolean().optional(),
    skillName: text(120),
    kind: z.enum([
      'skill_invocation',
      'llm_generation',
      'tool_call',
      'loop_step',
    ]),
    projectName: z.string().max(200).optional(),
    model: text(120).optional(),
    agent: text(120).optional(),
    duration: z.number().min(0).max(86_400),
    status: z.enum(['SUCCESS', 'ERROR']),
    error: z.string().max(MAX_ERROR_CHARS).optional(),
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
      .refine(
        (m) => JSON.stringify(m).length <= MAX_METADATA_CHARS,
        'metadata is over 8 KB'
      )
      .optional(),
  })
  .strict();

export type IngestEvent = z.infer<typeof IngestEventSchema>;

/**
 * The metadata keys dashboard cards count: Analysis Steps per Run reads `totalSteps`
 * and `intentPhase`, the rework count reads `passed`. The reflexion engine writes
 * the revision (at most 10) and a web chat turn its step count (at most 100).
 */
export const COUNTED_METADATA = {
  totalSteps: z.number().int().min(0).max(100),
  passed: z.boolean(),
  intentPhase: phaseEnum,
};

/**
 * The sender's metadata without a counted key whose value could not be real, and
 * the keys taken out. The event is kept (every event is), only the value is not.
 */
export function checkCountedMetadata(metadata: Record<string, unknown>): {
  metadata: Record<string, unknown>;
  dropped: string[];
} {
  const kept = { ...metadata };
  const dropped: string[] = [];
  for (const [key, schema] of Object.entries(COUNTED_METADATA)) {
    if (kept[key] === undefined || schema.safeParse(kept[key]).success)
      continue;
    delete kept[key];
    dropped.push(key);
  }
  return { metadata: kept, dropped };
}

// RecordEventParams fields the body carries. The rest (actorType, userEmail,
// environment) are the server's to stamp and are left out.
const SENT_FIELDS = [
  'skillName',
  'kind',
  'projectName',
  'model',
  'agent',
  'duration',
  'status',
  'error',
  'promptTokens',
  'completionTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'reasoningTokens',
  'usageFromProvider',
  'sessionId',
  'gitBranch',
  'prNumber',
  'autonomy',
  'loopRunId',
  'loopPhase',
  'teamRole',
  'metadata',
] as const satisfies readonly (keyof RecordEventParams)[];

/**
 * The body for one event. Null and undefined fields are left out (the schema has
 * no nulls), and a long error message is cut to fit. Not validated here: the
 * caller sends it and the server answers 400 if it does not fit the schema.
 */
export function toIngestEvent({
  params,
  eventId,
  mcpMethod,
  claimedUser,
}: {
  params: RecordEventParams;
  eventId: string;
  mcpMethod: McpMethod;
  claimedUser?: boolean;
}): IngestEvent {
  const body: Record<string, unknown> = { eventId, mcpMethod };
  if (claimedUser) body.claimedUser = true;
  for (const field of SENT_FIELDS) {
    const value = params[field];
    if (value !== null && value !== undefined) body[field] = value;
  }
  if (typeof body.error === 'string')
    body.error = body.error.slice(0, MAX_ERROR_CHARS);
  return body as IngestEvent;
}
