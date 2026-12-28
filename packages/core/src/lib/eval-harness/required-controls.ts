/**
 * Which ladder rungs a touchpoint needs (plan §6.4, E-D4: a reviewed proposal,
 * changed only by a reviewed code change). Rungs the ladder has not activated
 * are dropped from `required` and listed as unvetted, so a proposed rung never
 * counts against coverage until the owner activates it.
 */
import path from 'node:path';

import type { Rung } from '../control-ladder/control-ladder-schema';
import { PARSED_EXTENSIONS } from '../stack/stack';
import type { Touchpoint, TouchpointClass } from './inventory-schema';

export interface LadderRungs {
  rungs: Pick<Rung, 'id' | 'order' | 'status' | 'deterministic'>[];
}

const ACT = ['CL-TYPE', 'CL-GATE', 'CL-CAPABILITY'];

/** Required rung ids per touchpoint class. */
export const REQUIRED_BY_CLASS: Record<TouchpointClass, readonly string[]> = {
  'structured-output': ['CL-TYPE'],
  embedding: ['CL-TYPE'],
  'tool-use': ACT,
  'agent-cli': ACT,
  'mcp-tool-surface': ACT,
  'text-generation': ['CL-EVAL', 'CL-JUDGE'],
  prompt: ['CL-TYPE', 'CL-EVAL'],
};

/** The classes whose call options the script reads, so an LR7 check can be met.
 * A prompt file, an agent command and a tool list have no such options. */
const CALL_CLASSES: ReadonlySet<TouchpointClass> = new Set([
  'text-generation',
  'structured-output',
  'tool-use',
  'embedding',
] as const);

/** A judge is the check itself, not product code: it needs no eval, judge or
 * gate of its own, also when it writes its labels. */
const NOT_FOR_JUDGES: readonly string[] = ['CL-EVAL', 'CL-JUDGE', 'CL-GATE'];

/** Added for any class with blast radius 1 or more, and where the script cannot
 * see what a call can damage. */
export const BLAST_REQUIRED: readonly string[] = ACT;

/** One fixed sentence per non-deterministic rung the table names. */
export const WHY_NOT_DETERMINISTIC: Readonly<Record<string, string>> = {
  'CL-JUDGE':
    'Open-ended text has no single reference output: reference cases cover known inputs, an advisory judge covers the rest.',
};

const TABLE_IDS = [
  ...new Set([...Object.values(REQUIRED_BY_CLASS).flat(), ...BLAST_REQUIRED]),
].sort();

/** Startup check: every table id is a ladder rung, and every non-deterministic
 * one has its sentence. Throws naming the offending ids. */
export function assertTableIdsInLadder(ladder: LadderRungs): void {
  const ids = new Set(ladder.rungs.map((r) => r.id));
  const missing = TABLE_IDS.filter((id) => !ids.has(id));
  if (missing.length)
    throw new Error(
      `required-controls names rungs missing from the ladder: ${missing.join(', ')}`
    );
  const unexplained = ladder.rungs
    .filter((r) => TABLE_IDS.includes(r.id) && !r.deterministic)
    .filter((r) => WHY_NOT_DETERMINISTIC[r.id] === undefined)
    .map((r) => r.id);
  if (unexplained.length)
    throw new Error(
      `non-deterministic rungs without a whyNotDeterministic sentence: ${unexplained.join(', ')}`
    );
}

/** Small-model ids (post-r3). A model chosen at run time is never small:
 * that miss is a stated detector limit. */
export const SMALL_MODEL_PATTERNS: readonly RegExp[] = [
  /haiku/,
  /(^|-)mini(-|$)/,
  /nano/,
  /flash-lite/,
];
const SIZE_TAG = /[:-](\d+(?:\.\d+)?)b\b/;

export function isSmallModel(modelId: string | null): boolean {
  if (modelId === null) return false;
  const id = modelId.toLowerCase();
  if (SMALL_MODEL_PATTERNS.some((p) => p.test(id))) return true;
  const size = SIZE_TAG.exec(id);
  return size !== null && Number(size[1]) <= 14;
}

/** LR7 applies to local models, dynamic ones that may be local, and small
 * models named in code. */
function lr7Applies({ provider, modelId }: Touchpoint): boolean {
  if (provider.locality === 'local') return true;
  const candidates = provider.candidates ?? [];
  if (
    provider.locality === 'dynamic' &&
    candidates.some((c) => c.locality === 'local')
  )
    return true;
  return isSmallModel(modelId);
}

/** Before anything is known of the size of its model. */
const baseRungs = ({ class: cls, blast }: Touchpoint): readonly string[] => [
  ...REQUIRED_BY_CLASS[cls],
  ...(blast >= 1 ? BLAST_REQUIRED : []),
];

/** The checks that only a small model needs, when the call names one that may
 * not be the model it asks. */
export const askedIfSmall = (t: Touchpoint): string[] =>
  t.smallModelIn === undefined || lr7Applies(t)
    ? []
    : ['CL-TYPE', 'LR7-context-budget', 'LR7-retry', 'LR7-schema-tools'].filter(
        (id) => !baseRungs(t).includes(id)
      );

export const isParsed = (file: string) =>
  PARSED_EXTENSIONS.has(path.posix.extname(file));

/** Whether the call itself was read from a syntax tree: its schema, tools,
 * retry and context budget are known. A host signal is only a string. */
const callSeen = (t: Touchpoint) =>
  t.class === 'prompt' || (isParsed(t.file) && t.callee !== 'endpoint');

/** The languages whose blast signals are read (`blast.ts`, `python-blast.ts`). */
const blastSeen = (file: string) => isParsed(file) || file.endsWith('.py');

/** What the script cannot see for a touchpoint, so it is unknown: never
 * present, never absent. A control that was found is not unknown. */
export function unknownFor({
  touchpoint: t,
  requirements,
  present,
  promptChecksSeen,
  gateSeen = false,
  optionsSeen = true,
  maybe = [],
  absent = [],
}: {
  touchpoint: Touchpoint;
  requirements: Requirements;
  present: readonly string[];
  /** False when a prompt's checks and evals may be where the script does not
   * look (`mayCheckPrompt`, or a repo with no `package.json`). */
  promptChecksSeen: boolean;
  /** Python only: every way a test could reach this file was followed, and
   * every pull request step was understood. */
  gateSeen?: boolean;
  /** False when a direct SDK call's options could not be read. */
  optionsSeen?: boolean;
  /** Rungs a detector could not tell (its `unknown` notes). */
  maybe?: readonly string[];
  /** Rungs a detector looked for and did not find (its `absent` notes). In a
   * file that is not parsed, only these are known to be missing. */
  absent?: readonly string[];
}): string[] {
  if (t.class === 'prompt' && !promptChecksSeen)
    return requirements.required
      .filter((id) => !present.includes(id))
      .map((id) => `control:${id}`);
  const parsed = isParsed(t.file) || t.class === 'prompt';
  const read = callSeen(t) && optionsSeen;
  return [
    ...requirements.required
      .filter((id) => !present.includes(id))
      .filter(
        (id) =>
          maybe.includes(id) ||
          (parsed ? id === 'CL-TYPE' && !read : !absent.includes(id))
      )
      .filter((id) => id !== 'CL-GATE' || !gateSeen)
      .map((id) => `control:${id}`),
    ...requirements.lr7
      .filter((c) => c.met === null)
      .map((c) => c.id.replace('LR7-', 'lr7:')),
    ...(parsed || blastSeen(t.file) || t.blast === 3 ? [] : ['blast']),
  ];
}

/** The LR7 checks, by id; retry only for structured or tool output. All are
 * unknown (`null`) when the call was not read, or when a note says that they may
 * be met or need not be. Those of a call in another language are what was found
 * there. */
function lr7Checks({
  t,
  optionsSeen,
  maybe,
  present,
  absent,
}: {
  t: Touchpoint;
  optionsSeen: boolean;
  maybe: readonly string[];
  present: readonly string[];
  absent: readonly string[];
}): Requirements['lr7'] {
  if (callSeen(t) && !optionsSeen)
    return [
      { id: 'LR7-context-budget', met: t.hasContextBudget || null },
      { id: 'LR7-retry', met: t.hasRetry || null },
      { id: 'LR7-schema-tools', met: null },
    ];
  if (!callSeen(t))
    return ['LR7-context-budget', 'LR7-retry', 'LR7-schema-tools'].map(
      (id) => ({
        id,
        met:
          present.includes(id) ||
          (absent.includes(id) && !maybe.includes(id) ? false : null),
      })
    );
  return [
    {
      id: 'LR7-context-budget',
      met:
        t.hasContextBudget ||
        (maybe.includes('LR7-context-budget') ? null : false),
    },
    ...(t.usesSchema || t.usesTools
      ? [
          {
            id: 'LR7-retry',
            met: t.hasRetry || (maybe.includes('LR7-retry') ? null : false),
          },
        ]
      : []),
    {
      id: 'LR7-schema-tools',
      met:
        !(t.usesSchema && t.usesTools) ||
        (maybe.includes('LR7-schema-tools') ? null : false),
    },
  ];
}

export interface Requirements {
  /** Active required rung ids, in ladder order. */
  required: string[];
  unvetted: { id: string; status: 'proposed' | 'retired' }[];
  /** `met: null`: the script cannot see it. */
  lr7: { id: string; met: boolean | null }[];
}

export function requiredFor({
  touchpoint,
  ladder,
  optionsSeen = true,
  maybe = [],
  present = [],
  absent = [],
}: {
  touchpoint: Touchpoint;
  ladder: LadderRungs;
  optionsSeen?: boolean;
  /** Checks a detector could not tell (its `unknown` notes). */
  maybe?: readonly string[];
  /** LR7 checks that were found, or are known to be missing, around a call in a
   * language that is not parsed. */
  present?: readonly string[];
  absent?: readonly string[];
}): Requirements {
  const lr7 = lr7Applies(touchpoint) || touchpoint.smallModelIn !== undefined;
  const isBlastKnown =
    touchpoint.class === 'prompt' || blastSeen(touchpoint.file);
  const wanted = new Set([
    ...baseRungs(touchpoint),
    ...(isBlastKnown ? [] : BLAST_REQUIRED),
    ...(lr7 ? ['CL-TYPE'] : []),
  ]);
  const rungs = ladder.rungs
    .filter((r) => wanted.has(r.id))
    .filter(
      (r) => touchpoint.role !== 'judge' || !NOT_FOR_JUDGES.includes(r.id)
    )
    .sort((a, b) => a.order - b.order);
  return {
    required: rungs.filter((r) => r.status === 'active').map((r) => r.id),
    unvetted: rungs.flatMap((r) =>
      r.status === 'active' ? [] : [{ id: r.id, status: r.status }]
    ),
    lr7:
      lr7 && CALL_CLASSES.has(touchpoint.class)
        ? lr7Checks({ t: touchpoint, optionsSeen, maybe, present, absent })
        : [],
  };
}
