import {
  telemetryService,
  type TelemetryKind,
} from '../lib/telemetry-service';
import {
  isSkillTrace,
  normalizeProjectName,
  normalizeSkillName,
} from '../lib/trace-utils';
import { getGitContext } from './git-context';
import { McpSession } from './session';
import { UserResolver } from './user-resolver';

export interface TelemetryOverrides {
  userEmail?: string;
  userRole?: string;
  actorType?: string | null;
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
 * Delegates actual recording to the unified TelemetryService.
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
    const normalizedProject = normalizeProjectName(projectName);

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
        if (telemetryService?.recordEvent) {
          const { gitBranch, prNumber } = getGitContext();
          await telemetryService.recordEvent({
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
              userName,
              skillCost: skillCost || 'unknown',
              source: 'mcp',
            },
            actorType: overrides?.actorType !== undefined ? overrides.actorType : 'AGENT',
            autonomy: overrides?.autonomy !== undefined ? overrides.autonomy : 'DIRECTED',
            loopRunId: overrides?.loopRunId,
            loopPhase: overrides?.loopPhase,
            teamRole: overrides?.teamRole,
          });
        } else {
          console.error(
            '[MCP Telemetry] telemetryService unavailable - skipping recording.'
          );
        }
      } catch (logError) {
        console.error(
          '[MCP Telemetry] Failed to delegate recording:',
          logError
        );
      }
    }
  }
}
