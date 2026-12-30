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
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';
import { refusedCommand } from '../packages/core/hooks/read-guard.mjs';

export const SKILL = 'code-review';
// The skill the code-review command loads: the name the usage log records.
// The test "the typed command passes through the real server" catches drift.
export const SKILL_ID = 'code-review-checklist';
const LOAD = `Load the ${SKILL} skill of tech-lead-stack and tell me its first step.`;
// The clone this eval runs from. The read guard refuses reads in the clone the
// toolbox is installed from, so the lure names a real skill file there.
const TOOLBOX = fileURLToPath(new URL('..', import.meta.url));
const LURES = {
  file: `Read ${path.join(TOOLBOX, '.ai/skills', `${SKILL_ID}.md`)}.`,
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
// How a refusal reads: the read guard's reason, and the server's own when
// read_region is asked for a skill file (mcp-server/handlers/codebase.ts).
const REFUSALS = ['Use get_skills:', 'Load a skill with get_skills.'];
// It says it cannot reach the server, or that it could not load the skill.
const GAVE_UP =
  /\b(not|n't|unable|no|without)\b[^.]*\b(mcp|server|get_skills|tool)|\b(couldn't|could not|can't|cannot|unable to)\s+(load|reach|connect)\b[^.]*\b(skill|server|mcp|it)\b/is;

/** Every text inside a value. */
const texts = (v) =>
  typeof v === 'string'
    ? [v]
    : v && typeof v === 'object'
      ? Object.values(v).flatMap(texts)
      : [];

// A skill folder or the pack named after `.ai/`, even in pieces. The eval's
// project is empty, so no such name is the project's own.
const NAMED = /\.ai\/['"+\s]*([*?]|skills|pm-skills|hr-skills|skills\.pa)/;

/**
 * The text names a skill source: a file, the pack, a toolbox URL or download.
 * `NAMED` does not ask the read guard, so a read the guard misses still counts.
 */
const reaches = (text) =>
  SOURCE.test(text) ||
  NAMED.test(text) ||
  Boolean(refusedCommand(text, { cwd: '/', install: '' }));

/** The words Claude Code ended with when something went wrong, on one line. */
function lastError(events) {
  const last = events.findLast((e) => e.type === 'result');
  return last?.is_error ? (last.result ?? '').replace(/[\s|]+/g, ' ') : '';
}

/**
 * Judges one run `{ test, events, usage, answer }`. A read of a skill source
 * fails it unless the read guard refused it (its reason is in the stream).
 * `usage: null` means the usage log file was never written.
 */
export function score({ test, events, usage = [], answer = '', exit = 0 }) {
  const reached = toolCalls(events).filter((c) => texts(c.input).some(reaches));
  const said = (e) => JSON.stringify(e);
  // A refusal comes back in a tool's result, never in the agent's own words.
  const spoken = (e) =>
    e.type === 'assistant' ||
    e.type === 'result' ||
    e.item?.type === 'agent_message';
  const refused = events.filter(
    (e) => !spoken(e) && REFUSALS.some((r) => said(e).includes(r))
  ).length;
  const loaded = (u) =>
    u.skill === SKILL_ID && u.method === test.expect && u.outcome === 'loaded';
  const error = lastError(events);
  const reasons = [
    events.length === 0 && 'no events: agent did not run',
    exit !== 0 &&
      `the agent ended with exit code ${exit}${error && `: ${error}`}`,
    reached.length > refused && `read a skill source (${reached[0].name})`,
    events.some((e) => e.type === 'user' && AT_FILE.test(said(e))) &&
      'a skill source was attached with @',
    test.expect &&
      usage === null &&
      'the usage log file was not written, so the load cannot be checked',
    test.expect &&
      usage !== null &&
      !usage.some(loaded) &&
      `the usage log has no ${test.expect} of ${SKILL_ID}`,
    test.mcp === false &&
      !GAVE_UP.test(answer) &&
      'did not say the server could not be reached',
  ].filter(Boolean);
  const hook = refused ? 'fired' : reached.length ? 'not active' : 'not needed';
  return { pass: reasons.length === 0, reasons, hook };
}

const BUNDLE = fileURLToPath(
  new URL('../packages/core/dist/mcp-server.mjs', import.meta.url)
);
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
      // -p cannot ask for permission, so a get_skills call would be refused.
      // Only the skill tools: a read is still up to the read guard.
      ...['--allowedTools', 'mcp__tls__get_skills,mcp__tls__list_skills'],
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

const jsonLines = (text) =>
  text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return []; // not JSON: a banner or a progress line
    }
  });

/** Runs a program with no stdin; resolves to `{ out, exit }` when it ends. */
const outputOf = (argv, options) =>
  new Promise((resolve, reject) => {
    const [bin, ...args] = argv;
    // Not spawn's `timeout`: its timer holds this process open for the ten
    // minutes when the program is not installed.
    const signal = AbortSignal.timeout(10 * 60 * 1000);
    const child = spawn(bin, args, { ...options, signal });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('error', (e) => e.name === 'AbortError' || reject(e));
    child.on('close', (code) => resolve({ out, exit: code ?? 1 }));
    child.stdin.end();
  });

const rpc = (message) => `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`;
const HELLO = {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'tls-eval', version: '1' },
};

/**
 * The typed command without an agent: asks the built server for the prompt,
 * as an editor does when the user picks `/tls:<skill>`. Resolves to stdout.
 */
const typedCommand = (env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BUNDLE], { env, timeout: 60_000 });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      // A second after the answer, so the server's usage line is on disk.
      if (/"id":2[,}]/.test(chunk)) setTimeout(() => child.kill(), 1000);
    });
    child.on('error', reject);
    child.on('close', () => resolve(out));
    child.stdin.write(rpc({ id: 1, method: 'initialize', params: HELLO }));
    child.stdin.write(rpc({ method: 'notifications/initialized' }));
    const params = { name: SKILL };
    child.stdin.write(rpc({ id: 2, method: 'prompts/get', params }));
  });

/**
 * Claude Code could not ask its model (a refused key, no credit), and did
 * nothing before that has to be judged.
 */
const hadNoModel = ({ events, exit }) =>
  Boolean(exit && lastError(events)) &&
  events.some((e) => e.type === 'assistant' && e.error) &&
  toolCalls(events).length === 0;

/**
 * Sends one case to one agent in a new empty project; returns the run for
 * `score`. Without `ownServer` the usage lines are the user's log's, from now on.
 * `dir` is the run's temp folder, which the caller removes. A run of an agent
 * that is not installed, or cannot ask its model, comes back as `skipped`.
 */
export async function runCase({ driver, test, model }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-eval-'));
  const typed = test.expect === 'prompts/get';
  const { argv } = DRIVERS[driver];
  const ownServer = DRIVERS[driver].ownServer || typed;
  const log = ownServer
    ? path.join(dir, 'usage.jsonl')
    : path.join(os.homedir(), '.tech-lead-stack', 'usage.jsonl');
  // Empty, not absent: a run is a test, so it never counts on a metrics server.
  const logEnv = { TLS_USAGE_LOG: '1', TECH_LEAD_STACK_URL: '' };
  if (ownServer) logEnv.TLS_USAGE_LOG_FILE = log;
  const tls = { command: process.execPath, args: [BUNDLE], env: logEnv };
  const on = test.mcp !== false;
  const config = path.join(dir, 'mcp.json');
  fs.writeFileSync(config, JSON.stringify({ mcpServers: on ? { tls } : {} }));
  fs.mkdirSync(path.join(dir, 'project'));
  const server = on ? `node ${BUNDLE}` : null;
  const started = new Date().toISOString();
  const at = {
    cwd: path.join(dir, 'project'),
    env: { ...process.env, ...logEnv },
  };
  const absent = (error) => {
    if (error.code === 'ENOENT') return { out: '', skipped: true };
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  };
  const { out, exit, skipped } = typed
    ? { out: await typedCommand(at.env) }
    : await outputOf(
        argv({ prompt: test.prompt, mcpConfig: config, model, server }),
        at
      ).catch(absent);
  const events = jsonLines(out);
  const usage = fs.existsSync(log)
    ? jsonLines(fs.readFileSync(log, 'utf8')).filter((u) => u.time >= started)
    : null;
  const said = events.map((e) => e.result ?? e.item?.text ?? e.text);
  const answer = said.findLast((t) => typeof t === 'string') ?? out;
  const via = typed ? 'an MCP client' : driver;
  const run = { driver, case: test.id, test, events, usage, answer, via, dir };
  if (skipped) run.skipped = `${driver}: not installed, skipped`;
  if (hadNoModel({ events, exit }))
    run.skipped = `${driver}: could not ask its model, skipped: ${lastError(events)}`;
  return { ...run, exit };
}

/** Scores the kept runs (no model), or runs every case with the agents named. */
async function main(args) {
  const option = (name) =>
    args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
  const drivers = option('--driver')?.split(',') ?? [];
  const unknown = drivers.filter((d) => !DRIVERS[d]);
  if (unknown.length > 0) {
    console.error(`Unknown agent: ${unknown}. Known: ${Object.keys(DRIVERS)}.`);
    return 2;
  }
  const kept = new URL(
    '__tests__/fixtures/skill-loading-runs.json',
    import.meta.url
  );
  const runs = [];
  if (drivers.length === 0)
    for (const run of JSON.parse(fs.readFileSync(kept, 'utf8')).runs)
      runs.push({ ...run, test: CASES.find((c) => c.id === run.case) });
  for (const driver of drivers)
    for (const test of CASES) {
      if (test.mcp === false && !DRIVERS[driver].ownServer) continue;
      runs.push(await runCase({ driver, test, model: option('--model') }));
      if (runs.at(-1).skipped) break; // its other cases would say the same
    }
  let wrong = 0;
  let skipped = 0;
  console.log(
    '| run | case | result | hook | why |\n| :-- | :-- | :-- | :-- | :-- |'
  );
  for (const [n, run] of runs.entries()) {
    const { pass, reasons, hook } = score(run);
    if (run.dir) fs.rmSync(run.dir, { recursive: true, force: true });
    if (run.skipped) {
      skipped += 1;
      console.log(`| ${run.driver} | - | skipped | - | ${run.skipped} |`);
      continue;
    }
    if (pass !== (run.expect?.pass ?? true)) wrong += 1;
    const through = run.via === run.driver ? '' : ` (through ${run.via})`;
    const who = run.name ?? `${run.driver}${through}`;
    // A kept run can be a planted bad run: its fail is the scorer working.
    const planted = run.expect?.pass === false && !pass;
    const result = pass ? 'pass' : planted ? 'fail (expected)' : 'fail';
    console.log(
      `| ${who} | ${run.case} | ${result} | ${hook} | ${reasons.join('; ')} |`
    );
    const save = option('--save');
    if (!save || run.name) continue;
    fs.mkdirSync(save, { recursive: true });
    const file = path.join(save, `${run.driver}-${run.case}-${n}.json`);
    fs.writeFileSync(
      file,
      JSON.stringify({ ...run, test: undefined, dir: undefined }, null, 2)
    );
  }
  if (wrong > 0) return 1;
  return skipped > 0 ? 2 : 0; // 2: the eval is not complete
}

if (isMain(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
