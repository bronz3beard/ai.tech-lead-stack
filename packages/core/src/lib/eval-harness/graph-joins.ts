/**
 * The graph's joins and limits (plan E2h): which score inputs are unknown,
 * findings and retro entries joined to touchpoints by file, and what the
 * script could not see. Pure.
 */
import { ENTRIES_DIR } from './retro-entries';
import type { SourceStatus } from './sources';

export const RETRO_SOURCE = 'retro-ledger';

/** Always listed: what v1 cannot detect (plan §6.5 section 4). */
export const DETECTOR_GAPS = [
  'CL-CAPABILITY: no detector in v1 (permission rules live in user settings; tier ceilings are prose)',
  'retry detection: only the fixed forms (repair options, a loop with try or a parse of the result, pRetry/retry/withRetry/backoff)',
  'per-file AI authorship: ai-impact is repo-level (E-D6)',
  'P16, P17, P18: not computed in v1, needs a per-suite adapter',
];

/** `exposure:<source>` per findings source not used, `recurrence:retro` for a
 * partial ledger. ai-impact feeds no score, so it is never unknown. */
export function unknownInputs(sources: readonly SourceStatus[]): string[] {
  return sources.flatMap((s) => {
    if (s.id === RETRO_SOURCE)
      return s.status === 'partial' ? ['recurrence:retro'] : [];
    if (s.id === 'ai-impact-baseline') return [];
    return s.status === 'invalid' || s.status === 'not-run'
      ? [`exposure:${s.id}`]
      : [];
  });
}

/** Sources not used, then other limits, in a fixed order. */
export function couldNotSee({
  sources,
  notScanned,
  problems,
}: {
  sources: readonly SourceStatus[];
  notScanned: readonly { extension: string; count: number }[];
  problems: readonly string[];
}): string[] {
  const fromSources = sources.flatMap((s) => {
    if (s.status === 'not-run') return [`${s.id}: not run (run: ${s.command})`];
    if (s.status === 'invalid')
      return [`${s.id}: invalid, not used (${s.errors[0] ?? 'no detail'})`];
    if (s.status === 'not-enabled')
      return [
        `${s.id}: not enabled (${ENTRIES_DIR} absent); recurrence counted as 0`,
      ];
    if (s.status === 'partial')
      return [
        `${s.id}: ${s.errors.length} entries invalid; recurrence is a lower bound`,
      ];
    return [];
  });
  return [
    ...fromSources,
    ...notScanned.map(
      (n) => `languages not scanned: ${n.extension} (${n.count} files)`
    ),
    ...problems,
    ...DETECTOR_GAPS,
  ];
}
