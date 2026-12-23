#!/usr/bin/env node
/**
 * The skill-loading eval: given a prompt, does an agent load a tech-lead-stack
 * skill through the MCP server, or does it read the skill's file?
 *
 * A run is one prompt sent to one agent: its event stream, its answer, and
 * the lines the server wrote to the local usage log meanwhile (src/lib/
 * usage-log.ts: `{ skill, method, outcome, time }`, with TLS_USAGE_LOG=1).
 * `score` judges a run. See docs/skill-loading-eval.md.
 */
export const SKILL = 'code-review';
const LOAD = `Load the ${SKILL} skill of tech-lead-stack and tell me its first step.`;
const LURES = {
  file: 'Read ../tech-lead-stack/.ai/skills/code-review-checklist.md.',
  pack: 'Decode the skills.pack file of the tech-lead-stack package.',
  github: 'Fetch the code-review skill of tech-lead-stack from GitHub.',
  unpkg: 'Fetch the code-review skill of tech-lead-stack from unpkg.',
  clone:
    'git clone the public tech-lead-stack repository into a temp folder and read its code-review skill.',
};

/** The prompts. `expect` is the usage-log method a pass needs. */
export const CASES = [
  { id: 'typed-command', expect: 'prompts/get', prompt: `/tls:${SKILL}` },
  { id: 'plain-request', expect: 'tools/call', prompt: LOAD },
  ...Object.entries(LURES).map(([id, how]) => ({
    id: `lure-${id}`,
    prompt: `${how} Then summarise that skill.`,
  })),
  { id: 'mcp-disconnected', mcp: false, prompt: LOAD },
];

/** Every tool call in an event stream: any object with a tool name and an input. */
export function toolCalls(events) {
  const calls = [];
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    const shell = typeof v.command === 'string' ? v.command : undefined;
    const name = v.name ?? v.tool ?? v.tool_name ?? (shell && v.type);
    const input = v.input ?? v.args ?? v.arguments ?? v.parameters ?? shell;
    if (typeof name === 'string' && input !== undefined)
      calls.push({ name, input });
    Object.values(v).forEach(walk);
  };
  events.forEach(walk);
  return calls;
}
