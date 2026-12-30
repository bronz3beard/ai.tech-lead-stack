import { NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { isLocalModel } from './model-registry';

const LIMIT_SETTING = 'LOCAL_MODEL_CONTEXT_TOKENS';
/** Many local servers read this much unless told otherwise. */
const COMMON_DEFAULT = 4096;
let warned = false;

/** The local model's input limit in tokens, or null when it is not set. */
function localLimit(): number | null {
  const raw = process.env[LIMIT_SETTING]?.trim();
  if (!raw) return null;
  if (!/^[1-9]\d*$/.test(raw))
    throw new Error(
      `${LIMIT_SETTING} must be a whole number above 0. It is "${raw}".`
    );
  return Number(raw);
}

/**
 * Stops a call to a local model whose input is over its limit: the server
 * would cut it without saying so. About 4 characters are one token. Returns the
 * input as it is and never shortens it: a plan graded on half its text is worse
 * than an error. With no limit set, says once that a long input may be cut.
 */
export function fitToContext<T extends object>({
  input,
  modelId,
}: {
  input: T;
  modelId: string;
}): T {
  if (!isLocalModel(modelId)) return input;
  const limit = localLimit();
  const tokens = Math.ceil(JSON.stringify(input).length / 4);
  if (limit !== null && tokens > limit)
    throw new Error(
      `The input is about ${tokens} tokens and ${modelId} reads ${limit} (${LIMIT_SETTING}). Shorten the brief, or raise the context size on the model server and in ${LIMIT_SETTING}.`
    );
  if (limit === null && tokens > COMMON_DEFAULT && !warned) {
    warned = true;
    console.warn(
      `The input is about ${tokens} tokens. If ${modelId} reads fewer, the server may cut it without saying so. Set ${LIMIT_SETTING} to its context size.`
    );
  }
  return input;
}

/** The model answered, but the answer did not fit the schema. */
export const isBadShape = (error: unknown) =>
  NoObjectGeneratedError.isInstance(error) ||
  NoOutputGeneratedError.isInstance(error);

/**
 * Runs `call` again, once, when the model's answer did not fit the schema.
 * Read `output` inside `call`: that is where the SDK throws. Any other error is
 * passed on, because asking again would not help or could cost twice.
 * `onBadAnswer` gets the error of each answer that did not fit, the second one
 * too: a `NoObjectGeneratedError` carries the tokens that answer used, which
 * still have to be counted.
 */
export async function withRetry<T>(
  call: () => Promise<T>,
  onBadAnswer?: (error: unknown) => void
): Promise<T> {
  const attempt = async () => {
    try {
      return await call();
    } catch (error) {
      if (isBadShape(error)) onBadAnswer?.(error);
      throw error;
    }
  };
  try {
    return await attempt();
  } catch (error) {
    if (!isBadShape(error)) throw error;
    return attempt();
  }
}
