/**
 * Whether the lab (src/lab and src/app/(lab)) is on. Off unless `LAB=on`.
 *
 * No imports: the decoupling CI job replaces this file with
 * scripts/decoupling-stubs/lab-flag.ts and must still build.
 */
export const labEnabled = (): boolean => process.env.LAB === 'on';
