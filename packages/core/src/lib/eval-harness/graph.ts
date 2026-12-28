/**
 * Builds the eval-harness graph (plan E2h): requirements and scores per
 * touchpoint from the controls attached to it and the findings and retro
 * entries joined to its file, then the ranked gaps. Pure; the result is
 * parsed with `graphFileSchema`, so `graph.json` never lacks a gap field.
 */
import type { AuditFinding } from '../findings/audit-finding-schema';
import type { Check } from './collect-controls';
import type { Control } from './detect-controls';
import { couldNotSee, joinByFile, unknownInputs } from './graph-joins';
import {
  GRAPH_SCHEMA_VERSION,
  type GraphFile,
  graphFileSchema,
} from './graph-schema';
import type { InventoryFile, Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import {
  askedIfSmall,
  type LadderRungs,
  requiredFor,
  unknownFor,
} from './required-controls';
import type { RetroEntry } from './retro-entries';
import { gapsFor, scoreTouchpoint, sortGaps } from './scoring';
import type { SourceStatus } from './sources';

/** Requirements, present rungs and score per touchpoint (plan §6.4). */
export function scoreTouchpoints({
  touchpoints,
  controls,
  ladder,
  findings,
  edges,
  retroEntries,
  unknown,
  unseenPrompts,
  unreadOptions,
  seenGates,
  met = [],
  notes = [],
}: {
  touchpoints: readonly Touchpoint[];
  controls: readonly Control[];
  ladder: LadderRungs;
  findings: readonly Pick<GraphFile['findings'][number], 'id' | 'severity'>[];
  edges: readonly { from: string; to: string }[];
  retroEntries: readonly Pick<RetroEntry, 'id'>[];
  unknown: readonly string[];
  unseenPrompts: ReadonlySet<string>;
  unreadOptions?: ReadonlySet<string>;
  seenGates?: ReadonlySet<string>;
  met?: readonly Pick<Note, 'touchpointId' | 'rung'>[];
  notes?: readonly Note[];
}) {
  return touchpoints.map((touchpoint) => {
    const optionsSeen = !unreadOptions?.has(touchpoint.id);
    const own = notes.filter((n) => n.touchpointId === touchpoint.id);
    const inState = (state: Note['state']) =>
      own.filter((n) => n.state === state).map((n) => n.rung);
    const maybe = inState('unknown');
    const absent = inState('absent');
    const requirements = requiredFor({
      touchpoint,
      ladder,
      optionsSeen,
      maybe,
      present: met
        .filter((m) => m.touchpointId === touchpoint.id)
        .map((m) => m.rung),
      absent,
    });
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
    const unknownHere = unknownFor({
      touchpoint,
      requirements,
      present,
      promptChecksSeen: !unseenPrompts.has(touchpoint.file),
      optionsSeen,
      gateSeen: seenGates?.has(touchpoint.file),
      maybe,
      absent,
    });
    const score = scoreTouchpoint({
      // A prompt's blast is only the modes it lists, not something it does.
      blast: touchpoint.class === 'prompt' ? 0 : touchpoint.blast,
      requirements,
      present,
      severities: findings.filter((f) => from.has(f.id)).map((f) => f.severity),
      recurrence: retroEntries.filter((e) => from.has(e.id)).length,
      unknownInputs: unknown,
      unknown: unknownHere,
    });
    return {
      ...touchpoint,
      requirements,
      present,
      unknown: unknownHere,
      score,
    };
  });
}

/** The checks of a small model, where the call names one that may not be the
 * model it asks. */
const smallModelNotes = (touchpoints: readonly Touchpoint[]): Note[] =>
  touchpoints.flatMap((t) =>
    askedIfSmall(t).flatMap((rung) =>
      unknownNote({
        touchpointId: t.id,
        rung,
        evidence: t.smallModelIn ? [t.smallModelIn] : [],
      })
    )
  );

/** All checks of an address that a listed call may ask: they may be asked of that
 * call instead. */
const sharedAddressNotes = ({
  touchpoints,
  ladder,
}: {
  touchpoints: readonly Touchpoint[];
  ladder: LadderRungs;
}): Note[] =>
  touchpoints.flatMap((touchpoint) => {
    const { id, mayBeAskedIn: evidence } = touchpoint;
    if (!evidence) return [];
    const { required, lr7 } = requiredFor({ touchpoint, ladder });
    return [...required, ...lr7.map((c) => c.id)].flatMap((rung) =>
      unknownNote({ touchpointId: id, rung, evidence })
    );
  });

/** The notes behind the unknown checks, sorted. A gap has the evidence of what
 * is absent, and a note about a check that is present or not required says
 * nothing. */
function unknownNotes({
  touchpoints,
  notes,
}: {
  touchpoints: readonly Pick<
    GraphFile['touchpoints'][number],
    'id' | 'unknown'
  >[];
  notes: readonly Note[];
}): Note[] {
  const unknown = new Map(touchpoints.map((t) => [t.id, t.unknown]));
  const key = (n: Note) => [n.touchpointId, n.rung, ...n.evidence].join('\n');
  const kept = notes.filter((n) => {
    const id = n.rung.startsWith('LR7-')
      ? n.rung.replace('LR7-', 'lr7:')
      : `control:${n.rung}`;
    return n.state === 'unknown' && unknown.get(n.touchpointId)?.includes(id);
  });
  const itemOf = (n: Note, e: string) => [n.touchpointId, n.rung, e].join('\n');
  /** Two detectors may name the same file for one check. The one that says why,
   * `<file>: <reason>`, counts. */
  const named = new Set(
    kept.flatMap((n) =>
      n.evidence.flatMap((e) => {
        const [file, reason] = e.split(': ');
        return reason ? [itemOf(n, file)] : [];
      })
    )
  );
  return kept
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
    .flatMap((n) => {
      const evidence = n.evidence.filter((e) => {
        const item = itemOf(n, e);
        return !named.has(item) && named.add(item);
      });
      return evidence.length > 0 ? [{ ...n, evidence }] : [];
    });
}

export function buildGraph(input: {
  generatedAt: string;
  inventory: Pick<InventoryFile, 'mode' | 'stack' | 'filesRead'> &
    Partial<Pick<InventoryFile, 'unreadAi'>>;
  ladder: LadderRungs & { reviewedAt: string };
  /** Touchpoints with roles applied, in inventory order. */
  touchpoints: readonly Touchpoint[];
  controls: readonly Control[];
  checks: readonly Check[];
  /** Findings sources, then ai-impact, then the retro ledger. */
  sources: readonly SourceStatus[];
  findings: readonly AuditFinding[];
  aiImpact: GraphFile['aiImpact'];
  retroEntries: readonly RetroEntry[];
  /** Files that could not be read or parsed. */
  problems: readonly string[];
  /** Prompt files whose checks may be where the script does not look. */
  unseenPrompts: ReadonlySet<string>;
  /** Ids of direct SDK calls whose options could not be read. */
  unreadOptions?: ReadonlySet<string>;
  /** Python files whose missing CI gate is known to be missing. */
  seenGates?: ReadonlySet<string>;
  /** The LR7 checks that were found around calls in files that are not parsed. */
  met?: readonly Pick<Note, 'touchpointId' | 'rung'>[];
  /** What the detectors could not prove, by touchpoint and rung. */
  notes?: readonly Note[];
}): GraphFile {
  const { ladder, sources } = input;
  const { findings, edges } = joinByFile(input);
  const notes = [
    ...(input.notes ?? []),
    ...smallModelNotes(input.touchpoints),
    ...sharedAddressNotes(input),
  ];
  const touchpoints = scoreTouchpoints({
    ...input,
    notes,
    findings,
    edges,
    unknown: unknownInputs(sources),
  });
  const gaps = touchpoints.flatMap((t) =>
    gapsFor({ ...t, touchpoint: t, ladder, notes })
  );
  const rungIds = (status: string) =>
    ladder.rungs.filter((r) => r.status === status).map((r) => r.id);
  return graphFileSchema.parse({
    schemaVersion: GRAPH_SCHEMA_VERSION,
    generatedAt: input.generatedAt,
    mode: input.inventory.mode,
    ladder: {
      reviewedAt: ladder.reviewedAt,
      active: rungIds('active'),
      proposed: rungIds('proposed'),
      retired: rungIds('retired'),
    },
    sources,
    aiImpact: input.aiImpact,
    touchpoints,
    controls: input.controls,
    findings,
    retroEntries: input.retroEntries.map(({ id, file, status }) => ({
      id,
      file,
      status,
    })),
    edges,
    gaps: sortGaps({ gaps, ladder }),
    notes: unknownNotes({ touchpoints, notes }),
    checks: input.checks,
    couldNotSee: couldNotSee({
      ...input.inventory,
      touchpoints,
      sources,
      problems: input.problems,
    }),
    stack: input.inventory.stack,
    unreadAi: input.inventory.unreadAi ?? [],
    filesRead: input.inventory.filesRead,
  });
}
