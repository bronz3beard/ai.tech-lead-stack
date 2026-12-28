import { NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';

const isBadShape = (error: unknown) =>
  NoObjectGeneratedError.isInstance(error) ||
  NoOutputGeneratedError.isInstance(error);

/**
 * Runs `call` again, once, when the model's answer did not fit the schema.
 * Read `output` inside `call`: that is where the SDK throws. Any other error is
 * passed on, because asking again would not help or could cost twice.
 */
export async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!isBadShape(error)) throw error;
    return call();
  }
}
