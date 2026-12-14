/**
 * The graph's joins and limits (plan E2h): which score inputs are unknown,
 * findings and retro entries joined to touchpoints by file, and what the
 * script could not see. Pure.
 */
import type { SourceStatus } from './sources';

export const RETRO_SOURCE = 'retro-ledger';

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
