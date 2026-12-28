/**
 * The ranked gaps as entries a person can work through: one entry per folder,
 * class and requirement, so the same fix is one line and not one per call.
 * Pure: every entry comes from `graph.json`.
 */
import path from 'node:path';

import type { GraphFile } from './graph-schema';
import type { TouchpointClass } from './inventory-schema';
import type { Gap } from './scoring';

export const MAX_ENTRIES = 10;
/** Evidence items one entry shows; the rest is counted. */
const MAX_EVIDENCE = 4;

export interface Entry {
  folder: string;
  class: TouchpointClass;
  requirement: string;
  /** One per place, the highest priority first. */
  gaps: Gap[];
}

/** The folder of a file. Every `SKILL.md` has a folder of its own, so skills
 * are grouped by the folder that holds those. */
export const folderOf = (file: string) => {
  const dir = path.posix.dirname(file);
  return path.posix.basename(file) === 'SKILL.md'
    ? path.posix.dirname(dir)
    : dir;
};

const code = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Every gap of the graph in one entry each. The highest priority comes first,
 * then the most places, then the key; the order does not depend on a locale. */
export function gapEntries(graph: GraphFile): Entry[] {
  const places = new Map(graph.touchpoints.map((t) => [t.id, t]));
  const entries = new Map<string, Entry>();
  for (const gap of graph.gaps) {
    const place = places.get(gap.touchpointId);
    if (!place) throw new Error(`no touchpoint ${gap.touchpointId}`);
    const folder = folderOf(place.file);
    const key = [folder, place.class, gap.requirement].join('\n');
    const entry = entries.get(key);
    if (entry) entry.gaps.push(gap);
    else
      entries.set(key, {
        folder,
        class: place.class,
        requirement: gap.requirement,
        gaps: [gap],
      });
  }
  // The gaps are sorted by priority, so the first of an entry is its highest.
  return [...entries]
    .sort(
      ([a, x], [b, y]) =>
        y.gaps[0].priority - x.gaps[0].priority ||
        y.gaps.length - x.gaps.length ||
        code(a, b)
    )
    .map(([, entry]) => entry);
}

export const topEntries = (graph: GraphFile): Entry[] =>
  gapEntries(graph).slice(0, MAX_ENTRIES);

/** An eval shows whether the answers are still good; every other check is code
 * around the model. */
export const needOf = (requirement: string): 'eval' | 'harness' =>
  ['CL-EVAL', 'CL-JUDGE'].includes(requirement) ? 'eval' : 'harness';

/** One entry in short, for `summary` and the report. */
export function entryView({ gaps, ...group }: Entry) {
  const [first] = gaps;
  const evidence = gaps.flatMap((g) => g.evidence);
  return {
    touchpointId: first.touchpointId,
    ...group,
    priority: first.priority,
    lowerBound: first.lowerBound,
    places: gaps.length,
    effort: first.effort,
    failureMode: first.failureMode,
    cheapestControl: first.cheapestControl,
    evidence: evidence.slice(0, MAX_EVIDENCE),
    moreEvidence: Math.max(0, evidence.length - MAX_EVIDENCE),
  };
}
