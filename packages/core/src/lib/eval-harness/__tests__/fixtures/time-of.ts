/** The processor time of some work, in milliseconds. The time on the clock also
 * counts what other programs do, and that of the whole process what its other
 * threads do, such as the garbage collector. */
export function timeOf(work: () => void): number {
  const started = process.threadCpuUsage();
  work();
  const { user, system } = process.threadCpuUsage(started);
  return (user + system) / 1000;
}

/** Work that grows with the square of its size takes 16 times as long. */
export const MAX_GROWTH = 10;

/** How much longer some work takes for four times the size. A limit in seconds
 * would fail on a slow machine. A busy one can only make a run slower, so when
 * it looks slow it is asked again, up to three times, and the fastest run of
 * each size counts. Give new input each time: a kept answer is always fast. */
export function growthOf(size: number, work: (size: number) => void): number {
  let [big, small] = [Infinity, Infinity];
  for (let run = 1; run <= 3 && !(big / small < MAX_GROWTH); run += 1) {
    big = Math.min(
      big,
      timeOf(() => work(4 * size))
    );
    small = Math.min(
      small,
      timeOf(() => work(size))
    );
  }
  return big / small;
}
