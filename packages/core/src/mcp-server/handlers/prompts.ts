import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FileSystemService } from '../../lib/skills/fs-service.js';
import { SkillHandlers } from './skills.js';

/**
 * Skills as MCP prompts. A prompt is user-controlled: the editor sends
 * `prompts/get` only when the user picks it, usually from the slash menu, and
 * the model cannot send it. So a skill loaded here is recorded as started by
 * the user (`mcpMethod: 'prompts/get'`), and one loaded with `get_skills` as
 * started by an agent.
 */

const CONTEXT_ARGUMENT = {
  name: 'context',
  description: 'Optional context, story, or slice',
  required: false,
};

/** Who asked, as the server knows it: never from tool arguments. */
export type PromptRequest = {
  name: string;
  context?: string;
  /** The editor's name from the MCP handshake (clientInfo). */
  client?: string;
  /** The project folder the editor named (MCP roots). */
  projectRoot?: string;
};

const stripFrontmatter = (text: string) =>
  text.replace(/^---\n[\s\S]*?\n---\n\s*/, '');

/** The guards (.ai/hooks) a get_skill call goes through: HookHandlers.evaluateHooks. */
type EvaluateHooks = (
  toolName: string,
  args: Record<string, unknown>
) => Promise<{
  allowed: boolean;
  refusalPayload?: { content?: { text?: string }[] };
}>;

export class PromptHandlers {
  constructor(
    private fsService: FileSystemService,
    private skillHandlers: SkillHandlers,
    private evaluateHooks: EvaluateHooks
  ) {}

  private async eligible() {
    const index = await this.skillHandlers.loadSurfaceIndex();
    return (index ?? []).filter((e) => e.ideEligible);
  }

  async listPrompts() {
    const prompts = (await this.eligible()).map((e) => ({
      name: e.name,
      description: e.description?.trim() || `Run the ${e.fetchName} skill`,
      arguments: [CONTEXT_ARGUMENT],
    }));
    return { prompts };
  }

  async getPrompt(request: PromptRequest) {
    const entry = (await this.eligible()).find((e) => e.name === request.name);
    if (!entry) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown prompt: ${request.name}`
      );
    }

    // The same guards as get_skill. The actor is USER because the user picked
    // the prompt (the server knows it; no argument says so), so guards against
    // agents pass, and the spec and review gates still apply.
    const hook = await this.evaluateHooks('get_skill', {
      skillName: entry.fetchName,
      actorType: 'USER',
    });
    if (!hook.allowed) {
      const reason =
        hook.refusalPayload?.content?.[0]?.text ?? 'A guard refused it.';
      return {
        description: entry.description,
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: `The ${entry.name} command was refused by a guard (.ai/hooks). Tell the user why, and do not run the skill:\n\n${reason}`,
            },
          },
        ],
      };
    }

    const loaded = await this.skillHandlers.handleGetSkill(
      'get_skill',
      { skillName: entry.fetchName, agent: request.client },
      { mcpMethod: 'prompts/get', projectRoot: request.projectRoot }
    );
    const skillText = loaded.content[0]?.text ?? '';
    if (loaded.isError) {
      throw new McpError(ErrorCode.InternalError, skillText);
    }

    const launcher = entry.workflowPath
      ? await fs
          .readFile(
            path.join(this.fsService.getRepoRoot(), entry.workflowPath),
            'utf-8'
          )
          .then(stripFrontmatter, () => null)
      : null;

    const text = [
      `The user started this with the ${entry.name} command. Phase 0 (skill`,
      `acquisition) is already done: the server loaded the "${entry.fetchName}"`,
      'skill below and recorded the run when the user picked the command. Do',
      `not call get_skills or get_skill for "${entry.fetchName}". Other skills`,
      'a step names are loaded as usual.',
      '',
      ...(launcher
        ? [`## Launcher: ${entry.name}`, '', launcher.trim(), '']
        : []),
      `## Skill: ${entry.fetchName}`,
      '',
      skillText.trim(),
      '',
      '---',
      '',
      'Additional context supplied by the user (may be empty):',
      '',
      request.context ?? '',
    ].join('\n');

    return {
      description: entry.description,
      messages: [
        { role: 'user' as const, content: { type: 'text' as const, text } },
      ],
    };
  }
}
