/**
 * Touchpoint priority (plan §6.4; weights are a proposal, E-D4):
 * `priority = (1 + blast) × (1 + exposure) × (1 + recurrence) × (1 − coverage)`.
 * The 1 keeps a call that can do nothing else above zero: its answer still
 * matters, so its gaps are ranked too.
 * An unknown input (a findings source invalid or not run, the retro ledger
 * partial) is counted as 0, a requirement the script cannot see as met, and
 * the result marked as a lower bound. A rung is
 * met only by a control of that rung id (E-D1).
 */
import { z } from 'zod';

import type { AuditFinding } from '../findings/audit-finding-schema';
import { gapText } from './gap-text';
import type { Touchpoint } from './inventory-schema';
import type { Note } from './note';
import {
  type LadderRungs,
  type Requirements,
  WHY_NOT_DETERMINISTIC,
} from './required-controls';

export const SEVERITY_WEIGHT: Readonly<
  Record<AuditFinding['severity'], number>
> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

export interface Score {
  coverage: number;
  exposure: number;
  recurrence: number;
  priority: number;
  /** True when an unknown input could raise the priority. */
  lowerBound: boolean;
  /** `exposure:<source>`, `recurrence:retro`, `control:<rung>`, `lr7:<check>`
   * or `blast`; empty when exact. */
  unknownInputs: string[];
}

/** The requirement ids (rungs, then LR7 checks) known not to be met. */
export function unmetRequirements({
  requirements,
  present,
  unknown = [],
}: {
  requirements: Requirements;
  present: readonly string[];
  /** From `unknownFor`. */
  unknown?: readonly string[];
}): string[] {
  return [
    ...requirements.required.filter(
      (id) => !present.includes(id) && !unknown.includes(`control:${id}`)
    ),
    ...requirements.lr7.filter((c) => c.met === false).map((c) => c.id),
  ];
}

export function scoreTouchpoint(input: {
  blast: number;
  requirements: Requirements;
  /** Rung ids of the controls attached to the touchpoint. */
  present: readonly string[];
  /** Severities of the findings joined to the touchpoint. */
  severities: readonly AuditFinding['severity'][];
  recurrence: number;
  /** Run-wide: findings sources and the retro ledger. */
  unknownInputs: readonly string[];
  /** This touchpoint's own, from `unknownFor`. */
  unknown?: readonly string[];
}): Score {
  const { required, lr7 } = input.requirements;
  const total = required.length + lr7.length;
  const unmet = unmetRequirements(input).length;
  const coverage = total === 0 ? 1 : (total - unmet) / total;
  const exposure = input.severities.reduce(
    (sum, s) => sum + SEVERITY_WEIGHT[s],
    0
  );
  const priority =
    (1 + input.blast) *
    (1 + exposure) *
    (1 + input.recurrence) *
    (1 - coverage);
  const own = input.unknown ?? [];
  const exact = coverage === 1 && own.length === 0;
  const unknownInputs = exact ? [] : [...input.unknownInputs, ...own];
  return {
    coverage,
    exposure,
    recurrence: input.recurrence,
    priority,
    lowerBound: unknownInputs.length > 0,
    unknownInputs,
  };
}

const oneLine = z.string().regex(/^[^\n]{1,200}$/);

/** A gap on a non-deterministic rung must say why in one line. */
export const gapSchema = z
  .strictObject({
    touchpointId: z.string().min(1),
    /** A rung id or an LR7 check id. */
    requirement: z.string().min(1),
    deterministic: z.boolean(),
    failureMode: oneLine,
    cheapestControl: oneLine,
    effort: z.enum(['S', 'M', 'L']),
    whyNotDeterministic: oneLine.optional(),
    priority: z.number().min(0),
    lowerBound: z.boolean(),
    unknownInputs: z.array(z.string().min(1)),
    /** The touchpoint's `<file>:<line>`, then what a detector looked at and
     * found missing (`<name> <file>:<line>`). */
    evidence: z.array(z.string().min(1)).min(1),
  })
  .refine((g) => g.deterministic || g.whyNotDeterministic !== undefined, {
    path: ['whyNotDeterministic'],
    message: 'a non-deterministic rung needs a one-line whyNotDeterministic',
  });

export type Gap = z.infer<typeof gapSchema>;

/** One gap per unmet requirement; LR7 checks are deterministic. */
export function gapsFor({
  touchpoint,
  requirements,
  present,
  unknown,
  score,
  ladder,
  notes = [],
}: {
  touchpoint: Pick<Touchpoint, 'id' | 'class' | 'file' | 'line'>;
  requirements: Requirements;
  present: readonly string[];
  unknown?: readonly string[];
  score: Score;
  ladder: LadderRungs;
  notes?: readonly Note[];
}): Gap[] {
  return unmetRequirements({ requirements, present, unknown }).map(
    (requirement) => {
      const rung = ladder.rungs.find((r) => r.id === requirement);
      const deterministic = rung?.deterministic ?? true;
      return gapSchema.parse({
        touchpointId: touchpoint.id,
        requirement,
        deterministic,
        ...gapText({ cls: touchpoint.class, requirement }),
        ...(deterministic
          ? {}
          : { whyNotDeterministic: WHY_NOT_DETERMINISTIC[requirement] }),
        priority: score.priority,
        lowerBound: score.lowerBound,
        unknownInputs: score.unknownInputs,
        evidence: [
          `${touchpoint.file}:${touchpoint.line}`,
          ...notes
            .filter(
              (n) =>
                n.state === 'absent' &&
                n.touchpointId === touchpoint.id &&
                n.rung === requirement
            )
            .flatMap((n) => n.evidence),
        ],
      });
    }
  );
}

const code = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Priority desc, then touchpoint id, then ladder order; LR7 checks (not
 * rungs) after the rungs, by id. Code-unit order, locale-free. */
export function sortGaps({
  gaps,
  ladder,
}: {
  gaps: readonly Gap[];
  ladder: LadderRungs;
}): Gap[] {
  const order = new Map(ladder.rungs.map((r) => [r.id, r.order]));
  const rank = (g: Gap) => order.get(g.requirement) ?? Infinity;
  return [...gaps].sort(
    (a, b) =>
      b.priority - a.priority ||
      code(a.touchpointId, b.touchpointId) ||
      rank(a) - rank(b) ||
      code(a.requirement, b.requirement)
  );
}
