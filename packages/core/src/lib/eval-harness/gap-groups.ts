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
const MAX_EVIDENCE = 3;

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

/** Each of `gaps` in one entry. The highest priority comes first, then the most
 * places, then the key; the order does not depend on a locale. */
export function gapEntries(
  graph: Pick<GraphFile, 'touchpoints' | 'gaps'>
): Entry[] {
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

/** An eval shows whether the answers are still good; every other check is code
 * around the model. */
export const needOf = (requirement: string): 'eval' | 'harness' =>
  ['CL-EVAL', 'CL-JUDGE'].includes(requirement) ? 'eval' : 'harness';

/** The gaps to build first. A missing eval is one of them only when a finding
 * or a past problem points at its place; the others are in `evalsToAdd`. */
export function rankedEntries({ touchpoints, gaps }: GraphFile): Entry[] {
  const pointedAt = new Set(
    touchpoints
      .filter((t) => t.score.exposure > 0 || t.score.recurrence > 0)
      .map((t) => t.id)
  );
  return gapEntries({
    touchpoints,
    gaps: gaps.filter(
      (g) =>
        needOf(g.requirement) === 'harness' || pointedAt.has(g.touchpointId)
    ),
  });
}

export const topEntries = (graph: GraphFile): Entry[] =>
  rankedEntries(graph).slice(0, MAX_ENTRIES);

type Place = GraphFile['touchpoints'][number];

/** The ids of the checks the script could not see at a place. An unknown blast
 * radius is not a check. */
export const unseenChecks = (place: Place) =>
  place.unknown
    .filter((u) => u !== 'blast')
    .map((u) => u.replace(/^control:/, '').replace(/^lr7:/, 'LR7-'));

/** What may hold a check that could not be told at `places`: the evidence that
 * most of them share, or the place itself, and how many others there are. */
function evidenceOf({
  graph,
  places,
  requirement,
}: {
  graph: GraphFile;
  places: readonly Place[];
  requirement: string;
}) {
  const seen = new Map<string, number>();
  for (const { id, file, line } of places) {
    const reasons = graph.notes
      .filter((n) => n.touchpointId === id && n.rung === requirement)
      .flatMap((n) => n.evidence);
    for (const reason of reasons.length ? reasons : [`${file}:${line}`]) {
      const isName = /^[\w$]+$/.test(reason);
      const item = isName ? `${reason} ${file}:${line}` : reason;
      seen.set(item, (seen.get(item) ?? 0) + 1);
    }
  }
  const [[evidence]] = [...seen].sort(([a, x], [b, y]) => y - x || code(a, b));
  return { evidence, moreEvidence: seen.size - 1 };
}

/** Every harness check that could not be told, in one entry per folder, class
 * and requirement, the most places first. */
export function unseenEntries(graph: GraphFile) {
  const groups = new Map<string, { places: Place[]; requirement: string }>();
  for (const place of graph.touchpoints)
    for (const requirement of unseenChecks(place)) {
      if (needOf(requirement) === 'eval') continue;
      const key = [folderOf(place.file), place.class, requirement].join('\n');
      const group = groups.get(key);
      if (group) group.places.push(place);
      else groups.set(key, { places: [place], requirement });
    }
  return [...groups]
    .sort(([a, x], [b, y]) => y.places.length - x.places.length || code(a, b))
    .map(([, { places, requirement }]) => ({
      folder: folderOf(places[0].file),
      class: places[0].class,
      requirement,
      places,
      ...evidenceOf({ graph, places, requirement }),
    }));
}

/** Every place that lacks an eval and is not in `rankedEntries`, and every
 * place whose eval was not proven, with the evidence to open. */
export function evalsToAdd(graph: GraphFile) {
  const ranked = new Set(rankedEntries(graph).flatMap((e) => e.gaps));
  const missing = graph.touchpoints.flatMap((place) => {
    const requirements = graph.gaps
      .filter((g) => g.touchpointId === place.id && !ranked.has(g))
      .map((g) => g.requirement);
    return requirements.length ? [{ place, requirements }] : [];
  });
  const unproven = graph.touchpoints.flatMap((place) => {
    const requirements = unseenChecks(place).filter(
      (id) => needOf(id) === 'eval'
    );
    if (!requirements.length) return [];
    const [requirement] = requirements;
    return [
      {
        place,
        requirements,
        ...evidenceOf({ graph, places: [place], requirement }),
      },
    ];
  });
  return { missing, unproven };
}

/** One entry in short, for `summary` and the report. */
export function entryView({ gaps, ...group }: Entry) {
  const [first] = gaps;
  const evidence = gaps.flatMap((g) => g.evidence);
  return {
    touchpointId: first.touchpointId,
    ...group,
    need: needOf(first.requirement),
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
