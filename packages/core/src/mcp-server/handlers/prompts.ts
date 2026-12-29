import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { readInstalledPacks } from '../../lib/install-record.js';
import { menuLine } from '../../lib/skills/menu-line.js';
import { SkillHandlers, type FoundSkill, type SurfaceEntry } from './skills.js';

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

/** What the editor shows for a prompt in its `/` menu. */
const menuDescription = (e: SurfaceEntry) =>
  e.summary
    ? menuLine({ category: e.category, summary: e.summary })
    : `Run the ${e.fetchName} skill`;

/** Who asked, as the server knows it: never from tool arguments. */
export type PromptRequest = {
  name: string;
  context?: string;
  /** The editor's name from the MCP handshake (clientInfo). */
  client?: string;
  /** The project folder the editor named (MCP roots). */
  projectRoot?: string;
};

/** The guards (.ai/hooks) a get_skills call goes through: HookHandlers.evaluateHooks. */
type EvaluateHooks = (
  toolName: string,
  args: Record<string, unknown>
) => Promise<{
  allowed: boolean;
  refusalPayload?: { content?: { text?: string }[] };
  found?: FoundSkill;
  warnings?: string[];
}>;

export class PromptHandlers {
  constructor(
    private skillHandlers: SkillHandlers,
    private evaluateHooks: EvaluateHooks
  ) {}

  /**
   * The commands of the packs installed on this computer. With no install
   * record (a clone where `init` never ran) that is the Developer pack;
   * `get_skills` still loads any skill by name.
   */
  private async eligible() {
    const [index, packs] = await Promise.all([
      this.skillHandlers.loadSurfaceIndex(),
      readInstalledPacks(),
    ]);
    const installed: string[] = packs;
    return (index ?? []).filter(
      (e) => e.ideEligible && installed.includes(e.pack)
    );
  }

  async listPrompts() {
    const prompts = (await this.eligible()).map((e) => ({
      name: e.name,
      description: menuDescription(e),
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

    // The same guards as get_skills. The actor is USER because the user picked
    // the prompt (the server knows it; no argument says so), so guards against
    // agents pass, and the plan gate still applies.
    const hook = await this.evaluateHooks('get_skills', {
      skillName: entry.fetchName,
      actorType: 'USER',
    });
    if (!hook.allowed) {
      const reason =
        hook.refusalPayload?.content?.[0]?.text ?? 'A guard refused it.';
      return {
        description: menuDescription(entry),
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
      'get_skills',
      { skillName: entry.fetchName, agent: request.client },
      {
        mcpMethod: 'prompts/get',
        projectRoot: request.projectRoot,
        found: hook.found,
        warnings: hook.warnings,
      }
    );
    const skillText = loaded.content[0]?.text ?? '';
    if (loaded.isError) {
      throw new McpError(ErrorCode.InternalError, skillText);
    }

    const text = [
      `The user started this with the ${entry.name} command. Phase 0 (skill`,
      `acquisition) is already done: the server loaded the "${entry.fetchName}"`,
      'skill below and recorded the run when the user picked the command. Do',
      `not call get_skills for "${entry.fetchName}". Other skills a step names`,
      'are loaded as usual.',
      '',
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
      description: menuDescription(entry),
      messages: [
        { role: 'user' as const, content: { type: 'text' as const, text } },
      ],
    };
  }
}
