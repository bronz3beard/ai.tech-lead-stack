/** The JSON an agent may see about one touchpoint (`show`), before the byte cap.
 * Pure. */
import { unseenChecks } from './gap-groups';
import { NO_RECIPE } from './gap-text';
import type { GraphFile } from './graph-schema';
import type { ProjectFiles } from './project-files';
import { solutionFor } from './solutions';

/** `capJson` drops these array tails in this order. The gaps go last: code to
 * build (`solutions`) without its gap helps nobody. */
export const TOUCHPOINT_DROP_ORDER = [
  'retroEntries',
  'findings',
  'controls',
  'checks',
  'notes',
  'solutions',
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
 * be told in case it is not there. */
export function solutionsOf({
  graph,
  id,
  project,
}: {
  graph: GraphFile;
  id: string;
  /** Read for the file of this touchpoint: it names what stands in the code. */
  project: ProjectFiles;
}) {
  const place = graph.touchpoints.find((t) => t.id === id);
  if (!place) return [];
  const build = (state: 'missing' | 'could not tell', ids: string[]) =>
    ids
      .filter((requirement) => requirement !== NO_RECIPE)
      .map((requirement) => ({
        requirement,
        state,
        ...solutionFor({ place, requirement, ...project }),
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
