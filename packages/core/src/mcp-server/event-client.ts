import { randomUUID } from 'node:crypto';
import {
  IngestEventSchema,
  toIngestEvent,
  type McpMethod,
} from '../lib/ingest-event';
import type { RecordEventParams } from '../lib/telemetry-types';
import { type EventOutbox, outboxFor } from './event-outbox';
import { track } from './in-progress';

// Sends the MCP server's usage events to the metrics server (POST /api/events) with the
// agent token in TECH_LEAD_API_KEY. The server stamps who sent each event.

export type McpEvent = {
  params: RecordEventParams;
  /** The MCP request behind the event: `prompts/get` when the user picked the slash command. */
  mcpMethod: McpMethod;
  /** A launcher file told the agent a person started this tool call. */
  claimedUser?: boolean;
};

export type EventClient = {
  /**
   * Resolves as soon as the event is safe on disk, so a slow metrics server never
   * holds up a skill. `stored` then says whether the server took it (or already
   * had it); when it did not, the event stays on disk and is sent again later.
   * Neither ever rejects.
   */
  send(event: McpEvent): Promise<{ stored: Promise<boolean> }>;
};

const TIMEOUT_MS = 3_000;
/** Waits before the 2nd and 3rd attempt. Only network errors and 5xx are retried. */
const RETRY_DELAYS_MS = [200, 400];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** A server that answers again gets the events it missed, looked for this often. */
const RESEND_EVERY_MS = 60_000;
/** A younger file may still be on its way from another MCP server. */
const RESEND_MIN_AGE_MS = 60_000;
/** Few enough at a time to leave room under a server's rate limit for new events. */
const RESEND_AT_ONCE = 20;
/** One event the server cannot take must not hold back the rest; an outage should. */
const RESEND_STOP_AFTER = 3;

const OFF: EventClient = {
  send: async () => ({ stored: Promise.resolve(false) }),
};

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
  | { stored: true }
  /** `final`: the server will never take this event, so it is not kept. */
  | { stored: false; retry: boolean; final: boolean; reason: string };

/** A late event says when it happened: the server stamps when it arrives. */
function withOccurredAt(body: string, savedAt: Date): string {
  const event = JSON.parse(body);
  const late = {
    ...event,
    metadata: { ...event.metadata, occurredAt: savedAt.toISOString() },
  };
  // Full metadata has no room for it, and the server would refuse the event.
  return IngestEventSchema.safeParse(late).success
    ? JSON.stringify(late)
    : body;
}

export function createEventClient({
  url,
  token,
  outbox = outboxFor(url),
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (line) => console.error(line),
}: {
  url: string;
  token: string;
  outbox?: EventOutbox;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}): EventClient {
  let lastResend = 0;
  let resending = false;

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
        final: res.status === 400,
        reason:
          REFUSED[res.status] ?? `the metrics server answered ${res.status}`,
      };
    } catch (error) {
      return {
        stored: false,
        retry: true,
        final: false,
        reason: `the metrics server is unreachable (${(error as Error).message})`,
      };
    }
  };

  const attemptWithRetries = async (body: string): Promise<Attempt> => {
    for (let tries = 0; ; tries++) {
      const result = await attempt(body);
      if (result.stored || !result.retry || tries >= RETRY_DELAYS_MS.length)
        return result;
      await sleep(RETRY_DELAYS_MS[tries]);
    }
  };

  /** Sends some of what an earlier outage left behind, oldest first. */
  const resendSome = async () => {
    const ids = await outbox.waiting(RESEND_MIN_AGE_MS);
    let failures = 0;
    for (const id of ids.slice(0, RESEND_AT_ONCE)) {
      const saved = await outbox.read(id);
      if (!saved) continue; // another MCP server sent it
      let body: string;
      try {
        body = withOccurredAt(saved.body, saved.savedAt);
      } catch {
        await outbox.remove(id); // not JSON: a damaged file
        continue;
      }
      const result = await attempt(body);
      if (result.stored || result.final) {
        await outbox.remove(id);
        failures = 0;
      } else if (!result.retry || ++failures >= RESEND_STOP_AFTER) return;
    }
  };

  const resendWaiting = async () => {
    if (resending || Date.now() - lastResend < RESEND_EVERY_MS) return;
    resending = true;
    try {
      await resendSome();
    } catch (error) {
      log(`[Telemetry] event files: ${(error as Error).message}`);
    } finally {
      lastResend = Date.now();
      resending = false;
    }
  };

  const deliver = async ({
    eventId,
    body,
    label,
    saved,
  }: {
    eventId: string;
    body: string;
    label: string;
    saved: boolean;
  }): Promise<boolean> => {
    const result = await attemptWithRetries(body);
    if (!result.stored) {
      const kept = saved && !result.final;
      log(
        `[Telemetry] ${label} ${kept ? 'not sent yet, kept to send later' : 'not recorded'}: ${result.reason}.`
      );
    }
    // The answer above stands, whatever happens to the files.
    try {
      if (result.stored || result.final) await outbox.remove(eventId);
      if (result.stored) {
        await outbox.markStored();
        void resendWaiting();
      } else await outbox.prune();
    } catch (error) {
      log(`[Telemetry] event files: ${(error as Error).message}`);
    }
    return result.stored;
  };

  return {
    async send({ params, mcpMethod, claimedUser }) {
      // One id for every attempt, so a retry of an event the server did store is not stored twice.
      const eventId = randomUUID();
      const body = JSON.stringify(
        toIngestEvent({ params, eventId, mcpMethod, claimedUser })
      );
      const saving = outbox.save(eventId, body).then(
        () => true,
        (error: Error) => {
          log(`[Telemetry] event not saved to disk: ${error.message}`);
          return false;
        }
      );
      // A server that stops lets this finish, but not the sending below.
      const saved = await track(saving);
      const stored = deliver({
        eventId,
        body,
        label: `${params.kind} ${params.skillName}`,
        saved,
      });
      // Nothing on disk to send later: wait for this one.
      if (!saved) await stored;
      return { stored };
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
