import { NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';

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
