/**
 * `report.md` from `graph.json` by a fixed template (plan E2i, §6.5): coverage
 * matrix by ladder kind, ranked gaps, judge checks, and what the script could
 * not see. Pure and deterministic. Script-only
 * output holds no model text: model passes (E3) are merged later inside
 * `<!-- model:<touchpointId> -->` blocks only.
 */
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
