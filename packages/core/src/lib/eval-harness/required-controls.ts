/**
 * Which ladder rungs a touchpoint needs (plan §6.4, E-D4: a reviewed proposal,
 * changed only by a reviewed code change). Rungs the ladder has not activated
 * are dropped from `required` and listed as unvetted, so a proposed rung never
 * counts against coverage until the owner activates it.
 */
import type { Rung } from '../control-ladder/control-ladder-schema';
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

/** Added for any class with blast radius 1 or more. */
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

/** The LR7 checks, by id; retry only for structured or tool output. */
function lr7Checks(t: Touchpoint): Requirements['lr7'] {
  return [
    { id: 'LR7-context-budget', met: t.hasContextBudget },
    ...(t.usesSchema || t.usesTools
      ? [{ id: 'LR7-retry', met: t.hasRetry }]
      : []),
    { id: 'LR7-schema-tools', met: !(t.usesSchema && t.usesTools) },
  ];
}

export interface Requirements {
  /** Active required rung ids, in ladder order. */
  required: string[];
  unvetted: { id: string; status: 'proposed' | 'retired' }[];
  lr7: { id: string; met: boolean }[];
}

export function requiredFor({
  touchpoint,
  ladder,
}: {
  touchpoint: Touchpoint;
  ladder: LadderRungs;
}): Requirements {
  const lr7 = lr7Applies(touchpoint);
  const wanted = new Set([
    ...REQUIRED_BY_CLASS[touchpoint.class],
    ...(touchpoint.blast >= 1 ? BLAST_REQUIRED : []),
    ...(lr7 ? ['CL-TYPE'] : []),
  ]);
  const rungs = ladder.rungs
    .filter((r) => wanted.has(r.id))
    .sort((a, b) => a.order - b.order);
  return {
    required: rungs.filter((r) => r.status === 'active').map((r) => r.id),
    unvetted: rungs.flatMap((r) =>
      r.status === 'active' ? [] : [{ id: r.id, status: r.status }]
    ),
    lr7: lr7 ? lr7Checks(touchpoint) : [],
  };
}
