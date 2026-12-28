/** The processor time of some work, in milliseconds. The time on the clock also
 * counts what other programs do, and that of the whole process what its other
 * threads do, such as the garbage collector. */
export function timeOf(work: () => void): number {
  const started = process.threadCpuUsage();
  work();
  const { user, system } = process.threadCpuUsage(started);
  return (user + system) / 1000;
}
