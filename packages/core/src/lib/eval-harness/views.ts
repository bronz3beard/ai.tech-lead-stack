/** The JSON a model may see about one touchpoint (`show`, and the model-pass
 * prompt), before the byte cap. Pure. */
import { unseenChecks } from './gap-groups';
import type { GraphFile } from './graph-schema';
import { solutionFor } from './solutions';

/** `capJson` drops these array tails in this order, gaps last. */
export const TOUCHPOINT_DROP_ORDER = [
  'retroEntries',
  'findings',
  'controls',
  'checks',
  'notes',
  'gaps',
] as const;

/** One touchpoint with its gaps, controls, checks, notes and linked nodes, or
 * `undefined` when the graph has no such touchpoint. */
export function touchpointView(graph: GraphFile, id: string) {
  const touchpoint = graph.touchpoints.find((t) => t.id === id);
  if (!touchpoint) return undefined;
  const linked = new Set(
    graph.edges.filter((e) => e.to === id).map((e) => e.from)
  );
  return {
    generatedAt: graph.generatedAt,
    mode: graph.mode,
    touchpoint,
    gaps: graph.gaps.filter((g) => g.touchpointId === id),
    controls: graph.controls.filter((c) => c.attachedTo.includes(id)),
    checks: graph.checks.filter((c) => c.subject === id),
    notes: graph.notes.filter((n) => n.touchpointId === id),
    findings: graph.findings.filter((f) => linked.has(f.id)),
    retroEntries: graph.retroEntries.filter((r) => linked.has(r.id)),
  };
}

/** What to build for each gap of a touchpoint, and for each check that could not
 * be told in case it is not there. `CL-CAPABILITY` has no recipe yet. */
export function solutionsOf(graph: GraphFile, id: string) {
  const place = graph.touchpoints.find((t) => t.id === id);
  if (!place) return [];
  const build = (state: 'missing' | 'could not tell', ids: string[]) =>
    ids
      .filter((requirement) => requirement !== 'CL-CAPABILITY')
      .map((requirement) => ({
        requirement,
        state,
        ...solutionFor({ place, requirement }),
      }));
  const gaps = graph.gaps.filter((g) => g.touchpointId === id);
  return [
    ...build(
      'missing',
      gaps.map((g) => g.requirement)
    ),
    ...build('could not tell', unseenChecks(place)),
  ];
}
