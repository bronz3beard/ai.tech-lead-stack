import type { CallToolRequest, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { Handlers } from './handlers.js';
import { validateGetSkillsToolCall } from './handlers/get-skill-args.js';

/**
 * Allows the system to read the instructions for one or more specific skills.
 * This teaches the system exactly how to perform a specialized task or workflow.
 */
export const GET_SKILLS_TOOL: Tool = {
  name: 'get_skills',
  description: 'Reads the content of one or more skill markdown files.',
  inputSchema: {
    type: 'object',
    properties: {
      skillName: {
        type: 'string',
        description:
          'One skill name. Kept for compatibility with existing callers.',
      },
      name: {
        type: 'string',
        description: 'Alias for skillName.',
      },
      names: {
        oneOf: [
          { type: 'string', minLength: 1 },
          {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            minItems: 1,
          },
        ],
        description: 'One or more skill names, loaded in this order.',
      },
      skillNames: {
        oneOf: [
          { type: 'string', minLength: 1 },
          {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            minItems: 1,
          },
        ],
        description: 'Alias for names.',
      },
      mode: {
        type: 'string',
        description: "'auto' | 'interview' (default 'interview')",
      },
      budget: {
        type: 'object',
        properties: {
          maxCostUsd: { type: 'number' },
          maxTotalTokens: { type: 'number' },
        },
      },
      projectName: { type: 'string', minLength: 1 },
      model: { type: 'string', minLength: 1 },
      agent: { type: 'string', minLength: 1 },
      loopRunId: {
        type: 'string',
        description: 'Optional: ID of the loop run for tracking.',
      },
      teamRole: {
        type: 'string',
        description: 'Optional: Role of the team executing the skill.',
      },
      actorType: {
        type: 'string',
        description:
          'Optional: Type of actor (AGENT or USER). Omitted means AGENT: deploy- and scale-phase skills then run only after the user approves them in their editor. Pass USER only when a person started this call.',
      },
      reason: {
        type: 'string',
        description:
          'Required when you start a deploy- or scale-phase skill on your own (actorType not USER): why it needs to run now, in detail. The user reads it and approves, denies or answers.',
      },
      autonomy: {
        type: 'string',
        description: 'Optional: Autonomy level (AUTONOMOUS or DIRECTED).',
      },
      sessionId: {
        type: 'string',
        description:
          'Optional: one id you generate per workflow run and reuse on every call in that run, so analytics can group them.',
      },
      story: {
        type: 'string',
        description:
          'Direct user story input for standalone execution (materializes a spec).',
      },
      slice: {
        type: 'string',
        description:
          'Direct vertical slice input for standalone execution (materializes a slice-set).',
      },
    },
    required: ['projectName', 'model', 'agent'],
    anyOf: [
      { required: ['skillName'] },
      { required: ['name'] },
      { required: ['names'] },
      { required: ['skillNames'] },
    ],
  },
};

/** Validate and execute the public tool call. Kept separate from stdio startup
 * so the SDK transport test exercises this exact contract. */
export async function runGetSkillsToolCall(
  request: CallToolRequest,
  handlers: Pick<Handlers, 'handleGetSkills'>,
  signal?: AbortSignal
) {
  validateGetSkillsToolCall(request);
  return handlers.handleGetSkills(request.params.arguments ?? {}, signal);
}
