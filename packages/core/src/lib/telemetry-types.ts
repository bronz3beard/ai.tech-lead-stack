/**
 * What a usage event measures. Only `llm_generation` events carry token counts
 * from a model call the toolbox made:
 * - skill_invocation: a skill/workflow file was served (MCP get_skills).
 *   The LLM call runs on the agent's own subscription, so TLS never sees its tokens.
 * - llm_generation: an LLM call this stack made and saw usage for.
 * - tool_call: any other tool execution.
 * - loop_step: a reflexion phase marker that made no LLM call.
 */
export type TelemetryKind =
  'skill_invocation' | 'llm_generation' | 'tool_call' | 'loop_step';

export interface RecordEventParams {
  skillName: string;
  kind: TelemetryKind;
  projectName?: string;
  model?: string;
  agent?: string;
  duration: number;
  status: 'SUCCESS' | 'ERROR';
  error?: string;
  promptTokens?: number;
  completionTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  /** True when the token counts came from a provider response, not an estimate. */
  usageFromProvider?: boolean;
  userEmail?: string;
  /** Groups events into one session: loop run id or MCP session id. */
  sessionId?: string | null;
  gitBranch?: string | null;
  prNumber?: number | null;
  metadata?: Record<string, unknown>;
  actorType?: string | null;
  autonomy?: string | null;
  loopRunId?: string | null;
  loopPhase?: string | null;
  teamRole?: string | null;
}
