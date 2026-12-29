/**
 * Work the server lets finish, for a moment, before it exits: running calls
 * (a patch may be half written), background runs and builds that are stopping,
 * and usage events on their way to disk.
 */
const inProgress = new Set<Promise<unknown>>();

export function track<T>(work: Promise<T>): Promise<T> {
  inProgress.add(work);
  const done = () => inProgress.delete(work);
  work.then(done, done);
  return work;
}

/** Resolves when no tracked work is left, or after `limitMs`. */
export async function finishWork(limitMs: number): Promise<void> {
  const allDone = async () => {
    while (inProgress.size > 0) await Promise.allSettled(inProgress);
  };
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, limitMs);
  });
  await Promise.race([allDone(), limit]);
  clearTimeout(timer);
}
