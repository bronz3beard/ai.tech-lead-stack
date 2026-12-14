/**
 * `report.md` from `graph.json` by a fixed template (plan E2i, §6.5): coverage
 * matrix by ladder kind, ranked gaps, judge checks, and what the script could
 * not see. Pure and deterministic. Script-only
 * output holds no model text: model passes (E3) are merged later inside
 * `<!-- model:<touchpointId> -->` blocks only.
 */
import type { GraphFile } from './graph-schema';

export const KINDS = [
  'computational-guide',
  'computational-sensor',
  'inferential-sensor',
  'human',
] as const;
type Kind = (typeof KINDS)[number];

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const row = (cells: readonly string[]) => `| ${cells.map(cell).join(' | ')} |`;
const table = (head: readonly string[], rows: readonly string[][]) => [
  row(head),
  row(head.map(() => '---')),
  ...rows.map(row),
];
const num = (n: number) => String(Number(n.toFixed(2)));

/** A priority as a number, or `≥ n (unknown: …)` when it is a lower bound. */
export function priorityText(p: {
  priority: number;
  lowerBound: boolean;
  unknownInputs: readonly string[];
}): string {
  return p.lowerBound
    ? `≥ ${num(p.priority)} (unknown: ${p.unknownInputs.join(', ')})`
    : num(p.priority);
}

export function renderReport({
  graph,
  kinds,
}: {
  graph: GraphFile;
  /** Rung id → ladder kind. */
  kinds: ReadonlyMap<string, Kind>;
}): string {
  const matrix = graph.touchpoints.map((t) => {
    const ids = [...new Set([...t.requirements.required, ...t.present])];
    const byKind = KINDS.map((kind) => {
      const own = ids.filter((id) => kinds.get(id) === kind);
      const marks = own.map(
        (id) => `${id} ${t.present.includes(id) ? '✓' : '✗'}`
      );
      return marks.join(', ') || '·';
    });
    const lr7 = t.requirements.lr7.map((c) => `${c.id} ${c.met ? '✓' : '✗'}`);
    const unvetted = t.requirements.unvetted.map(
      (u) => `${u.id} (${u.status})`
    );
    return [
      t.id,
      t.class,
      t.provider.locality,
      ...byKind,
      lr7.join(', ') || '·',
      unvetted.join(', ') || '·',
      priorityText(t.score),
    ];
  });
  const gaps = graph.gaps.map((g, i) => [
    String(i + 1),
    g.touchpointId,
    g.requirement,
    priorityText(g),
    g.failureMode,
    g.cheapestControl,
    g.effort,
    g.whyNotDeterministic ?? '',
  ]);
  const checks = graph.checks.map((c) => [
    c.id,
    c.subject,
    c.computed ? 'computed' : 'not computed',
    c.detail,
  ]);
  const sources = graph.sources.map((s) => [
    s.id,
    s.status,
    s.command ?? s.file ?? '',
  ]);
  const ai = graph.aiImpact;
  return [
    '# eval-harness report',
    '',
    `Generated ${graph.generatedAt} · mode ${graph.mode} · ladder reviewed ${graph.ladder.reviewedAt}. Severity weights and the required-controls table are a proposal (E-D4).`,
    '',
    '## 1. Coverage matrix',
    '',
    ...table(
      [
        'Touchpoint',
        'Class',
        'Locality',
        ...KINDS,
        'LR7',
        'Unvetted',
        'Priority',
      ],
      matrix
    ),
    '',
    '## 2. Ranked gaps',
    '',
    ...(gaps.length
      ? table(
          [
            '#',
            'Touchpoint',
            'Required',
            'Priority',
            'Failure mode',
            'Cheapest control',
            'Effort',
            'Why not deterministic',
          ],
          gaps
        )
      : ['No gaps.']),
    '',
    '## 3. Checks',
    '',
    ...(checks.length
      ? table(['Check', 'Subject', 'Status', 'Evidence'], checks)
      : ['No judges found.']),
    '',
    '## 4. What I could not see',
    '',
    ...graph.couldNotSee.map((line) => `- ${line}`),
    '',
    ...table(['Source', 'Status', 'Command or file'], sources),
    '',
    ai
      ? `ai-impact (repo level, ${ai.generatedAt}): sample ${ai.sufficient ? 'sufficient' : 'insufficient'}; git deltas: ${ai.gitDeltas.join(', ') || 'none'}. Correlation, not causation; it changes no priority.`
      : 'ai-impact: not available.',
    '',
    '',
  ].join('\n');
}
