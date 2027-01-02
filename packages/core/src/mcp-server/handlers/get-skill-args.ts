import path from 'node:path';
import {
  ErrorCode,
  McpError,
  type CallToolRequest,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { withoutNulls } from './without-nulls.js';

const names = z.union([z.string(), z.array(z.string())]).optional();

/** What `get_skills` accepts. The guard and the loader both read it here, so
 * they can never disagree on which skills were asked for. */
const getSkillArgs = z.object({
  skillName: z.string().optional(),
  name: z.string().optional(),
  names,
  skillNames: names,
  projectName: z.string().optional(),
  model: z.string().optional(),
  agent: z.string().optional(),
  actorType: z.string().optional(),
  reason: z.string().optional(),
  story: z.string().optional(),
  slice: z.string().optional(),
  autonomy: z.string().optional(),
  loopRunId: z.string().optional(),
  teamRole: z.string().optional(),
  sessionId: z.string().optional(),
});

type NameGroup = string | string[] | undefined;

/** Keep the established alias precedence, but do not discard the rest of an
 * array. A field wins only when it contains a non-empty name. */
function requestedNames(data: {
  skillName?: string;
  name?: string;
  names?: string | string[];
  skillNames?: string | string[];
}): string[] | null {
  const groups: NameGroup[] = [
    data.skillName,
    data.name,
    data.names,
    data.skillNames,
  ];
  const selected = groups.find((group) =>
    Array.isArray(group)
      ? group.some((name) => name.length > 0)
      : Boolean(group)
  );
  if (selected === undefined) return null;
  const requested = Array.isArray(selected) ? selected : [selected];
  if (requested.some((name) => name.trim().length === 0)) return null;
  return requested;
}

/** The checked arguments and every sanitized skill file name asked for. */
export function readGetSkillArgs(args: Record<string, unknown>) {
  const parsed = getSkillArgs.safeParse(withoutNulls(args));
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const requested = requestedNames(parsed.data);
  if (requested === null || requested.length === 0)
    return {
      error:
        'Provide at least one non-empty skill name using skillName, name, names, or skillNames.',
    };
  const files = requested.map((name) => path.basename(name, '.md'));
  return { data: parsed.data, files, file: files[0] };
}

/** Validate the public MCP tool input. Internal prompt loads use the parser
 * directly because the server supplies their telemetry context itself. */
export function validateGetSkillsToolCall(request: CallToolRequest) {
  if (request.params.name !== 'get_skills') return;
  const read = readGetSkillArgs(request.params.arguments ?? {});
  if (read.error !== undefined)
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid get_skills arguments: ${read.error}`
    );
  for (const field of ['projectName', 'model', 'agent'] as const) {
    const value = read.data[field];
    if (typeof value !== 'string' || value.trim().length === 0)
      throw new McpError(
        ErrorCode.InvalidParams,
        `Invalid get_skills arguments: ${field} is required and must be a non-empty string.`
      );
  }
}

/** The skill tools serve text blocks; keeping this narrow also preserves the
 * existing callers' access to `content[0].text`. */
export type TextToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

/** The answer to arguments that cannot be read, from the guard or the loader. */
export const badArguments = (reason: string): TextToolResult => ({
  content: [{ type: 'text', text: `Error: ${reason}` }],
  isError: true,
});
