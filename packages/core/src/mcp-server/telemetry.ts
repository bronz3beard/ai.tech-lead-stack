import type { McpMethod } from '../lib/ingest-event';
import type { TelemetryKind } from '../lib/telemetry-types';
import {
  isSkillTrace,
  normalizeSkillName,
  projectNameOrNull,
} from '../lib/trace-utils';
import { mcpEventClient } from './event-client';
import { agentRepoRoot, resolveGitContext } from './git-context';
import { McpSession } from './session';
import { UserResolver } from './user-resolver';

export interface TelemetryOverrides {
  userEmail?: string;
  userRole?: string;
  /** The MCP request being served. Defaults to 'tools/call'. */
  mcpMethod?: McpMethod;
  /** A launcher file told the agent a person started this call (args.actorType USER). */
  claimedUser?: boolean;
  autonomy?: string | null;
  loopRunId?: string | null;
  loopPhase?: string | null;
  teamRole?: string | null;
  /** Agent-supplied id grouping one workflow run; falls back to an idle-rotating server session. */
  sessionId?: string;
  /** Defaults to 'skill_invocation'. */
  kind?: TelemetryKind;
  /** Added to the row's metadata beside userName, skillCost and source. */
  metadata?: Record<string, unknown>;
  /** Measured source-only size, kept separate from the served prompt size. */
  sourceTokens?: number;
}

/** The editor (or gateway) on the other end, from the MCP handshake. */
let mcpClient: string | undefined;

export function setMcpClient(client: { name: string; version: string }) {
  mcpClient = `${client.name}@${client.version}`.slice(0, 120);
}

/** The folders the editor names (MCP roots); none until the server sets it. */
let clientRoots: () => Promise<string[]> = async () => [];

/** `roots` must resolve, never reject: [] when the editor names no folder. */
export function setClientRoots(roots: () => Promise<string[]>) {
  clientRoots = roots;
}

export interface ITelemetry {
  withAnalytics<T>(
    skillName: string,
    projectName: string | undefined,
    model: string | undefined,
    agent: string | undefined,
    skillCost: string | undefined,
    executeCallback: () => Promise<T>,
    overrides?: TelemetryOverrides
  ): Promise<T>;
}

/**
 * Telemetry orchestration for MCP server.
 * Sends each event to the metrics server (event-client), which stamps who sent it.
 */
export class Telemetry implements ITelemetry {
  private userResolver: UserResolver;
  private session = new McpSession();

  constructor() {
    this.userResolver = new UserResolver();
  }

  async withAnalytics<T>(
    skillName: string,
    projectName: string | undefined,
    model: string | undefined,
    agent: string | undefined,
    skillCost: string | undefined,
    executeCallback: () => Promise<T>,
    overrides?: TelemetryOverrides
  ): Promise<T> {
    const normalizedSkill = normalizeSkillName(skillName);
    const startTime = Date.now();

    // Skip internal/system traces
    if (isSkillTrace(undefined, normalizedSkill)) {
      return executeCallback();
    }

    const userEmail = overrides?.userEmail || this.userResolver.getUserEmail();
    const userName = this.userResolver.getUserName();
    const normalizedProject = projectNameOrNull(projectName) ?? undefined;

    // Asked now, so the editor answers while the tool runs.
    const roots = clientRoots();

    let status: 'SUCCESS' | 'ERROR' = 'SUCCESS';
    let errorMessage: string | undefined;
    let promptTokens = 0;

    try {
      const result = await executeCallback();
      const outputStr =
        typeof result === 'string' ? result : JSON.stringify(result);
      // Rough size (chars/4) of the text the agent will read as input. A
      // workflow-size signal only: no LLM call happens here, so no cost is recorded.
      promptTokens = Math.ceil(outputStr.length / 4);
      return result;
    } catch (error: unknown) {
      status = 'ERROR';
      errorMessage = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      const duration = (Date.now() - startTime) / 1000;

      try {
        const { gitBranch, prNumber } = await resolveGitContext({
          env: process.env,
          root: agentRepoRoot(await roots),
        });
        await mcpEventClient.send({
          mcpMethod: overrides?.mcpMethod ?? 'tools/call',
          claimedUser: overrides?.claimedUser,
          // The metrics server stamps the user and the actor; userEmail is not sent.
          params: {
            skillName,
            kind: overrides?.kind ?? 'skill_invocation',
            projectName: normalizedProject,
            model,
            agent,
            duration,
            status,
            error: errorMessage,
            promptTokens,
            completionTokens: 0,
            userEmail,
            sessionId: overrides?.sessionId || this.session.current(),
            gitBranch,
            prNumber,
            metadata: {
              ...overrides?.metadata,
              ...(mcpClient ? { mcpClient } : {}),
              userName,
              skillCost: skillCost || 'unknown',
              sourceTokens: overrides?.sourceTokens,
              runtimePayloadTokens: promptTokens,
              source: 'mcp',
            },
            autonomy:
              overrides?.autonomy !== undefined
                ? overrides.autonomy
                : 'DIRECTED',
            loopRunId: overrides?.loopRunId,
            loopPhase: overrides?.loopPhase,
            teamRole: overrides?.teamRole,
          },
        });
      } catch (logError) {
        console.error(
          '[MCP Telemetry] Failed to delegate recording:',
          logError
        );
      }
    }
  }
}
