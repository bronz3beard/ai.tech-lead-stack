/**
 * `work`, or a rejection with the signal's reason when that comes first. Only
 * the waiting ends: the work goes on, for others who wait for it too.
 */
export async function untilAborted<T>(
  work: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) return work;
  signal.throwIfAborted();
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort);
  });
  return Promise.race([work, aborted]).finally(() =>
    signal.removeEventListener('abort', onAbort)
  );
}
