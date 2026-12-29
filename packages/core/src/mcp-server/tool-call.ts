import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type {
  ServerNotification,
  ServerRequest,
} from '@modelcontextprotocol/sdk/types.js';

/** What a running tool call has beside its arguments. */
export interface ToolCall {
  /** Aborted when the client cancels the call or the connection closes. */
  signal?: AbortSignal;
  /** Aborted when the server stops: for work that goes on after its call. */
  stopping?: AbortSignal;
  /** Tells the client the call is still going. Absent when it sent no progress token. */
  progress?: (message: string) => void;
}

/**
 * A client or gateway gives up on a call after a while, often 120 s. A call
 * with no progress token answers within this time; one with a token sends
 * progress this often, which starts the client's time limit again.
 */
export const ANSWER_WITHIN_MS = 100_000;
export const PROGRESS_EVERY_MS = 25_000;

/** The call for one MCP request. `progress` counts up by one each time. */
export function toolCall(
  extra: Pick<
    RequestHandlerExtra<ServerRequest, ServerNotification>,
    'signal' | '_meta' | 'sendNotification'
  >,
  stopping: AbortSignal
): ToolCall {
  const { signal } = extra;
  const progressToken = extra._meta?.progressToken;
  if (progressToken === undefined) return { signal, stopping };
  let progress = 0;
  return {
    signal,
    stopping,
    progress: (message) => {
      progress += 1;
      extra
        .sendNotification({
          method: 'notifications/progress',
          params: { progressToken, progress, message },
        })
        .catch(() => undefined); // the client is gone: nobody to tell
    },
  };
}

/** Aborted as soon as one of the given signals is. */
export const anySignal = (...signals: (AbortSignal | undefined)[]) =>
  AbortSignal.any(signals.filter((s) => s !== undefined));

/**
 * Keeps a long call from running silently: sends `message()` as progress every
 * PROGRESS_EVERY_MS, or, when the client takes no progress, calls `onLimit`
 * once after ANSWER_WITHIN_MS. Returns the function that ends the watch.
 */
export function watchTime(input: {
  call: ToolCall;
  message: () => string;
  onLimit: () => void;
}): () => void {
  const { progress } = input.call;
  const timer = progress
    ? setInterval(() => progress(input.message()), PROGRESS_EVERY_MS)
    : setTimeout(input.onLimit, ANSWER_WITHIN_MS);
  return () => clearTimeout(timer);
}

const OUT_OF_TIME = Symbol('out of time');

/**
 * Runs a scan of the project's files, which takes long on a very large or slow
 * folder. Its signal aborts when the call is cancelled, and when the call must
 * answer (see watchTime): then `ranOutOfTime(signal)` holds.
 */
export async function scanInTime<T>(input: {
  call: ToolCall;
  tool: string;
  scan: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  const limit = new AbortController();
  const endWatch = watchTime({
    call: input.call,
    message: () => `${input.tool} is still running`,
    onLimit: () => limit.abort(OUT_OF_TIME),
  });
  try {
    return await input.scan(anySignal(input.call.signal, limit.signal));
  } finally {
    endWatch();
  }
}

export const ranOutOfTime = (signal: AbortSignal) =>
  signal.reason === OUT_OF_TIME;
