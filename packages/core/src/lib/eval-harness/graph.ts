/**
 * Scores for the eval-harness graph (plan E2h): requirements and scores per
 * touchpoint from the controls attached to it and the findings and retro
 * entries joined to its file. Pure.
 */
import type { Control } from './detect-controls';
import type { GraphFile } from './graph-schema';
import type { Touchpoint } from './inventory-schema';
import { type LadderRungs, requiredFor } from './required-controls';
import type { RetroEntry } from './retro-entries';
import { scoreTouchpoint } from './scoring';

/** Requirements, present rungs and score per touchpoint (plan §6.4). */
export function scoreTouchpoints({
  touchpoints,
  controls,
  ladder,
  findings,
  edges,
  retroEntries,
  unknown,
}: {
  touchpoints: readonly Touchpoint[];
  controls: readonly Control[];
  ladder: LadderRungs;
  findings: readonly Pick<GraphFile['findings'][number], 'id' | 'severity'>[];
  edges: readonly { from: string; to: string }[];
  retroEntries: readonly Pick<RetroEntry, 'id'>[];
  unknown: readonly string[];
}) {
  return touchpoints.map((touchpoint) => {
    const requirements = requiredFor({ touchpoint, ladder });
    const present = [
      ...new Set(
        controls
          .filter((c) => c.attachedTo.includes(touchpoint.id))
          .map((c) => c.rung)
      ),
    ].sort();
    const from = new Set(
      edges.filter((e) => e.to === touchpoint.id).map((e) => e.from)
    );
    const score = scoreTouchpoint({
      blast: touchpoint.blast,
      requirements,
      present,
      severities: findings.filter((f) => from.has(f.id)).map((f) => f.severity),
      recurrence: retroEntries.filter((e) => from.has(e.id)).length,
      unknownInputs: unknown,
    });
    return { ...touchpoint, requirements, present, score };
  });
}
