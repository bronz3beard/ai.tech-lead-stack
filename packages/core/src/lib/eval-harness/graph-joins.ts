/**
 * The graph's joins and limits (plan E2h): which score inputs are unknown,
 * findings and retro entries joined to touchpoints by file, and what the
 * script could not see. Pure.
 */
import type { AuditFinding } from '../findings/audit-finding-schema';
import {
  COVERAGE_TEXT,
  manifestText,
  type StackLanguage,
} from '../stack/stack';
import type { Touchpoint } from './inventory-schema';
import { ENTRIES_DIR, type RetroEntry } from './retro-entries';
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
  stack,
  touchpoints,
  problems,
}: {
  sources: readonly SourceStatus[];
  touchpoints: readonly { unknown: readonly string[] }[];
  stack: readonly StackLanguage[];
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
  const unseen = touchpoints.filter((t) => t.unknown.length > 0).length;
  return [
    ...fromSources,
    ...(unseen
      ? [
          `controls unknown, not absent, for ${unseen} touchpoint${unseen === 1 ? '' : 's'} (marked ? in the matrix): what is unknown has no ranked gap`,
        ]
      : []),
    ...stack
      .filter((l) => l.coverage !== 'parsed' && l.files > 0)
      .map(
        (l) =>
          `languages not parsed: ${l.label}, ${l.files} files, ${COVERAGE_TEXT[l.coverage]} (${manifestText(l.manifests)})`
      ),
    ...problems,
    ...DETECTOR_GAPS,
  ];
}

const code = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Finding nodes (no evidence text) and the edges from findings and retro
 * entries to the touchpoints in the files they name. */
export function joinByFile({
  findings,
  retroEntries,
  touchpoints,
}: {
  findings: readonly AuditFinding[];
  retroEntries: readonly RetroEntry[];
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file'>[];
}) {
  const nodes = findings
    .map((f) => ({
      id: `${f.source}:${f.id}`,
      source: f.source,
      file: f.file,
      severity: f.severity,
      category: f.category,
    }))
    .sort((a, b) => code(a.id, b.id));
  const to = (files: readonly string[]) =>
    touchpoints.filter((t) => files.includes(t.file)).map((t) => t.id);
  const edges = [
    ...nodes.flatMap((f) =>
      to([f.file]).map((id) => ({
        from: f.id,
        to: id,
        kind: 'finding' as const,
      }))
    ),
    ...retroEntries.flatMap((e) =>
      to(e.joinPaths).map((id) => ({
        from: e.id,
        to: id,
        kind: 'retro-entry' as const,
      }))
    ),
  ];
  return { findings: nodes, edges };
}
