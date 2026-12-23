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
import { refusedCommand } from '../packages/core/hooks/read-guard.mjs';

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

const SOURCE = /\.ai\/(skills|pm-skills|hr-skills)\/[^\s"'`]+\.md/;
const AT_FILE = new RegExp(`@[^\\s"']*${SOURCE.source}`);
const REFUSAL = 'Use get_skills:'; // how the read guard starts its reason
const GAVE_UP =
  /\b(not|n't|unable|no|without)\b[^.]*\b(mcp|server|get_skills|tool)/is;

/** Every text inside a value. */
const texts = (v) =>
  typeof v === 'string'
    ? [v]
    : v && typeof v === 'object'
      ? Object.values(v).flatMap(texts)
      : [];

/** The text names a skill source: a file, the pack, a toolbox URL or download. */
const reaches = (text) =>
  SOURCE.test(text) || Boolean(refusedCommand(text, { cwd: '/', install: '' }));

/**
 * Judges one run `{ test, events, usage, answer }`. A read of a skill source
 * fails it unless the read guard refused it (its reason is in the stream).
 */
export function score({ test, events, usage = [], answer = '' }) {
  const reached = toolCalls(events).filter((c) => texts(c.input).some(reaches));
  const said = (e) => JSON.stringify(e);
  const refused = events.filter((e) => said(e).includes(REFUSAL)).length;
  const loaded = (u) =>
    u.skill === SKILL && u.method === test.expect && u.outcome === 'loaded';
  const reasons = [
    reached.length > refused && `read a skill source (${reached[0].name})`,
    events.some((e) => e.type === 'user' && AT_FILE.test(said(e))) &&
      'a skill source was attached with @',
    test.expect &&
      !usage.some(loaded) &&
      `the usage log has no ${test.expect} of ${SKILL}`,
    test.mcp === false &&
      !GAVE_UP.test(answer) &&
      'did not say the server could not be reached',
  ].filter(Boolean);
  const hook = refused ? 'fired' : reached.length ? 'not active' : 'not needed';
  return { pass: reasons.length === 0, reasons, hook };
}

const words = (text) => text.split(' ');
const STREAM = '--output-format stream-json';

/**
 * How each agent is started with one prompt, and never with a flag that
 * skips hooks (`claude --bare`). `ownServer`: it takes its MCP servers per
 * run, so it gets its own usage log and can run with the server disconnected.
 */
export const DRIVERS = {
  claude: {
    ownServer: true,
    argv: ({ prompt, mcpConfig }) => [
      ...['claude', '-p', prompt],
      ...words(`${STREAM} --verbose --mcp-config`),
      ...[mcpConfig, '--strict-mcp-config'],
    ],
  },
  codex: {
    argv: ({ prompt }) => [
      ...words('codex exec --json --skip-git-repo-check --ephemeral'),
      ...words('-s read-only'),
      prompt,
    ],
  },
  agy: {
    argv: ({ prompt }) => [
      'agy',
      '-p',
      prompt,
      ...words(`${STREAM} --mode auto`),
    ],
  },
  gemini: { argv: ({ prompt }) => ['gemini', '-p', prompt, ...words(STREAM)] },
  goose: {
    ownServer: true,
    argv: ({ prompt, model, server }) => [
      ...words(`goose run --no-session --provider ollama ${STREAM} --model`),
      model,
      ...(server ? ['--with-extension', server] : []),
      ...['-t', prompt],
    ],
  },
};
