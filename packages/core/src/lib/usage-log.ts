/**
 * The local usage log (metrics level 1), off unless TLS_USAGE_LOG=1: one JSON
 * line per skill load in ~/.tech-lead-stack/usage.jsonl, or the file
 * TLS_USAGE_LOG_FILE names. It is the user's own data: nothing here sends it
 * anywhere, and a line never holds the skill text, a key or tool arguments.
 */
import { appendFile, mkdir } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import type { McpMethod } from './ingest-event.js';

export type SkillUse = {
  skill: string;
  method: McpMethod;
  outcome: 'loaded' | 'not-found';
  durationMs: number;
  project?: string;
};

let editor: string | undefined;

/** The editor's name from the MCP handshake, set once by the server. */
export const setUsageEditor = (name: string | undefined) => {
  editor = name;
};

async function append(file: string, line: string) {
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, line, { mode: 0o600 });
}

/** The log file: TLS_USAGE_LOG_FILE, else ~/.tech-lead-stack/usage.jsonl. */
export const usageLogFileOf = (env: NodeJS.ProcessEnv) =>
  env.TLS_USAGE_LOG_FILE ||
  path.join(os.homedir(), '.tech-lead-stack', 'usage.jsonl');

/** Appends one line. Never throws and never needs awaiting: a failure goes to stderr. */
export function recordUsage(use: SkillUse, env = process.env): Promise<void> {
  if (env.TLS_USAGE_LOG !== '1') return Promise.resolve();
  const file = usageLogFileOf(env);
  const { project, ...rest } = use;
  const line = JSON.stringify({
    ...rest,
    time: new Date().toISOString(),
    ...(editor ? { editor } : {}),
    ...(env.TLS_USAGE_LOG_PROJECT === '1' && project ? { project } : {}),
  });
  return append(file, `${line}\n`).catch((err) =>
    console.error(`[tls] usage log not written: ${err?.message ?? err}`)
  );
}
