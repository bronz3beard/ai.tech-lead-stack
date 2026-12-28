import { NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { isLocalModel } from './model-registry';

const LIMIT_SETTING = 'LOCAL_MODEL_CONTEXT_TOKENS';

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
 * than an error.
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
  return input;
}

const isBadShape = (error: unknown) =>
  NoObjectGeneratedError.isInstance(error) ||
  NoOutputGeneratedError.isInstance(error);

/**
 * Runs `call` again, once, when the model's answer did not fit the schema.
 * Read `output` inside `call`: that is where the SDK throws. Any other error is
 * passed on, because asking again would not help or could cost twice.
 * `onRetry` gets the first error: a `NoObjectGeneratedError` carries the tokens
 * that answer used, which still have to be counted.
 */
export async function withRetry<T>(
  call: () => Promise<T>,
  onRetry?: (error: unknown) => void
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!isBadShape(error)) throw error;
    onRetry?.(error);
    return call();
  }
}
