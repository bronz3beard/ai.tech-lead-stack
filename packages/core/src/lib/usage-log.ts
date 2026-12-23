/**
 * The local usage log (metrics level 1), off unless TLS_USAGE_LOG=1: one JSON
 * line per skill load in ~/.tech-lead-stack/usage.jsonl, or the file
 * TLS_USAGE_LOG_FILE names. It is the user's own data: nothing here sends it
 * anywhere, and a line never holds the skill text, a key or tool arguments.
 */
import { appendFile, mkdir, rename, stat } from 'fs/promises';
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

const MAX_BYTES = 5 * 1024 * 1024;
// One write at a time in this server, so two loads never both rotate the log.
let queue: Promise<void> = Promise.resolve();
let editor: string | undefined;

/** The editor's name from the MCP handshake, set once by the server. */
export const setUsageEditor = (name: string | undefined) => {
  editor = name;
};

/** Resolves when every write started so far has finished (for tests). */
export const usageWritesSettled = () => queue;

async function append(file: string, line: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const size = await stat(file).then(
    (s) => s.size,
    () => 0
  );
  // Another server may have moved it a moment ago: then there is no file.
  // Not locked across servers: two rotating at the same moment can move the
  // fresh file over usage.1.jsonl and drop the older history (rare, accepted).
  if (size > MAX_BYTES)
    await rename(file, file.replace(/(\.jsonl)?$/, '.1$1')).catch((err) => {
      if (err?.code !== 'ENOENT') throw err;
    });
  await appendFile(file, line, { mode: 0o600 });
}

/** The log file: TLS_USAGE_LOG_FILE, else ~/.tech-lead-stack/usage.jsonl. */
export const usageLogFileOf = (env: NodeJS.ProcessEnv) =>
  env.TLS_USAGE_LOG_FILE ||
  path.join(os.homedir(), '.tech-lead-stack', 'usage.jsonl');

// A project name is the agent's own text: keep a package or folder name
// (npm scopes included, up to 64 characters), never a path or a sentence.
const PROJECT_NAME = /^(?=.{1,64}$)(?:@[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+$/;

/** Appends one line. Never throws and never needs awaiting: a failure goes to stderr. */
export function recordUsage(use: SkillUse, env = process.env): Promise<void> {
  if (env.TLS_USAGE_LOG !== '1') return Promise.resolve();
  const file = usageLogFileOf(env);
  const { project, ...rest } = use;
  const line = JSON.stringify({
    ...rest,
    time: new Date().toISOString(),
    ...(editor ? { editor } : {}),
    ...(env.TLS_USAGE_LOG_PROJECT === '1' && project
      ? { project: PROJECT_NAME.test(project) ? project : '(unknown)' }
      : {}),
  });
  queue = queue
    .then(() => append(file, `${line}\n`))
    .catch((err) =>
      console.error(`[tls] usage log not written: ${err?.message ?? err}`)
    );
  return queue;
}
