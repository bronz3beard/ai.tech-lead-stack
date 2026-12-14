/**
 * `report.md` from `graph.json` by a fixed template (plan E2i, §6.5): coverage
 * matrix by ladder kind, ranked gaps, judge checks, and what the script could
 * not see. Pure and deterministic. Script-only
 * output holds no model text: model passes (E3) are merged later inside
 * `<!-- model:<touchpointId> -->` blocks only.
 */
import type { GraphFile } from './graph-schema';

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

export function renderReport({ graph }: { graph: GraphFile }): string {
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
  return [
    '# eval-harness report',
    '',
    `Generated ${graph.generatedAt} · mode ${graph.mode} · ladder reviewed ${graph.ladder.reviewedAt}. Severity weights and the required-controls table are a proposal (E-D4).`,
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
    '',
  ].join('\n');
}
