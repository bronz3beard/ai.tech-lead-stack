import { randomUUID } from 'node:crypto';
import { toIngestEvent, type McpMethod } from '../lib/ingest-event';
import type { RecordEventParams } from '../lib/telemetry-service';

// Sends the MCP server's usage events to the metrics server (POST /api/events) with the
// agent token in TECH_LEAD_API_KEY. The server stamps who sent each event; this
// process has no database access for events.

export type McpEvent = {
  params: RecordEventParams;
  /** The MCP request behind the event: `prompts/get` when the user picked the slash command. */
  mcpMethod: McpMethod;
  /** A launcher file told the agent a person started this tool call. */
  claimedUser?: boolean;
};

export type EventClient = {
  /** True when the metrics server stored the event (or already had it). Never throws. */
  send(event: McpEvent): Promise<boolean>;
};

const TIMEOUT_MS = 3_000;
/** Waits before the 2nd and 3rd attempt. Only network errors and 5xx are retried. */
const RETRY_DELAYS_MS = [200, 400];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

const OFF: EventClient = { send: async () => false };

/**
 * The events URL for a metrics server's base URL, or why telemetry is off. Plain http is
 * allowed only for this machine: the token must not cross a network unencrypted.
 */
export function resolveEventsUrl(
  base: string | undefined
): { url: string } | { off: string } {
  if (!base) return { off: 'TECH_LEAD_STACK_URL is not set' };
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    return { off: 'TECH_LEAD_STACK_URL is not a URL' };
  }
  const local =
    parsed.protocol === 'http:' && LOCAL_HOSTS.includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !local) {
    return {
      off: 'TECH_LEAD_STACK_URL must use https (http only for localhost)',
    };
  }
  return { url: new URL('/api/events', parsed).toString() };
}

// Why the metrics server refused an event, for the stderr line. Never includes the token.
const REFUSED: Record<number, string> = {
  400: 'the metrics server rejected the event (is it older than this MCP server?)',
  401: 'TECH_LEAD_API_KEY is unknown, expired or revoked',
  403: 'the token may not send usage events',
  429: 'the token is over its rate limit',
};

type Attempt =
  { stored: true } | { stored: false; retry: boolean; reason: string };

export function createEventClient({
  url,
  token,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (line) => console.error(line),
}: {
  url: string;
  token: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}): EventClient {
  const attempt = async (body: string): Promise<Attempt> => {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return { stored: true };
      return {
        stored: false,
        retry: res.status >= 500,
        reason:
          REFUSED[res.status] ?? `the metrics server answered ${res.status}`,
      };
    } catch (error) {
      return {
        stored: false,
        retry: true,
        reason: `the metrics server is unreachable (${(error as Error).message})`,
      };
    }
  };

  return {
    async send({ params, mcpMethod, claimedUser }) {
      // One id for every attempt, so a retry of an event the server did store is not stored twice.
      const body = JSON.stringify(
        toIngestEvent({ params, eventId: randomUUID(), mcpMethod, claimedUser })
      );
      for (let tries = 0; ; tries++) {
        const result = await attempt(body);
        if (result.stored) return true;
        if (result.retry && tries < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[tries]);
          continue;
        }
        log(
          `[Telemetry] ${params.kind} ${params.skillName} not recorded: ${result.reason}.`
        );
        return false;
      }
    },
  };
}

/**
 * Whether the metrics server accepts this token for usage events, without storing
 * anything (GET /api/events), for `tech-lead-stack doctor`.
 */
export async function checkEventsToken({
  url,
  token,
  fetchImpl = fetch,
}: {
  url: string;
  token: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const res = await fetchImpl(url, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 204) return { ok: true };
    if (res.status === 405) {
      return {
        ok: false,
        reason: 'the metrics server is older than this MCP server',
      };
    }
    return {
      ok: false,
      reason:
        REFUSED[res.status] ?? `the metrics server answered ${res.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      reason: `the metrics server is unreachable (${(error as Error).message})`,
    };
  }
}

/**
 * The client for this process's environment, or one that sends nothing (with one
 * stderr line saying why) when the URL or token is missing. Never sends under Jest.
 */
export function eventClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  log: (line: string) => void = (line) => console.error(line)
): EventClient {
  if (env.NODE_ENV === 'test') return OFF;
  const off = (reason: string) => {
    log(
      `[Telemetry] Off: ${reason}. Usage events need a metrics server's URL and an agent token; see docs/usage-metrics.md.`
    );
    return OFF;
  };
  const resolved = resolveEventsUrl(env.TECH_LEAD_STACK_URL);
  if ('off' in resolved) return off(resolved.off);
  if (!env.TECH_LEAD_API_KEY) return off('TECH_LEAD_API_KEY is not set');
  return createEventClient({ url: resolved.url, token: env.TECH_LEAD_API_KEY });
}

// Built on first use, after config.ts has loaded the .env files.
let instance: EventClient | null = null;

export const mcpEventClient: EventClient = {
  send: (event) => (instance ??= eventClientFromEnv()).send(event),
};
