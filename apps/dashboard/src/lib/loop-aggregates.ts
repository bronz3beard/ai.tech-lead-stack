import type { StepMetric } from '@/components/dashboard/StepAnalyticsTable';
import { Prisma } from '@prisma/client';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { BILLED_ORIGIN, buildAnalyticsWhere } from './analytics-service';
import { computeStepMetrics } from './step-metrics';
import type { AggregateFilter } from './usage-aggregates';

/**
 * The rows that are steps: a reflexion step (a loop run's LLM call or marker) or a
 * web chat analysis turn, which the dashboard records itself. Any other row's step
 * count is not counted, whoever sent it.
 */
export const STEP_ROWS: Prisma.AnalyticsEventWhereInput = {
  OR: [
    { loopRunId: { not: null }, kind: { in: ['llm_generation', 'loop_step'] } },
    { kind: 'llm_generation', origin: BILLED_ORIGIN },
  ],
};

/**
 * Analysis steps per run over every step row in view that carries a step count. A run
 * counts once at its highest step total, which needs each event, so only the four
 * columns step counting reads are loaded.
 */
export async function getStepMetrics(filter: AggregateFilter): Promise<StepMetric[]> {
  const rows = await prisma.analyticsEvent.findMany({
    // DbNull on a path: the key is present (a JSON null included), as `!== undefined` was.
    where: {
      AND: [buildAnalyticsWhere(filter), STEP_ROWS, { metadata: { path: ['totalSteps'], not: Prisma.DbNull } }],
    },
    select: { id: true, skillName: true, loopRunId: true, metadata: true },
    // A run's tied step totals keep the first event seen, so the order must be fixed.
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
  return computeStepMetrics(
    rows.map((r) => ({
      id: r.id,
      name: r.skillName || 'unnamed-trace',
      loopRunId: r.loopRunId,
      metadata: (r.metadata as Record<string, unknown> | null) ?? {},
    }))
  );
}

/** Reflexion cost by engine phase, summed in the database over every event in view. */
export interface PhaseCost {
  phase: string;
  /** Cost and tokens of the phase's billed LLM calls only (origin web); see BILLED_LLM_CALLS. */
  cost: number;
  tokens: number;
  /** Distinct loop runs with an event in this phase. */
  totalRuns: number;
  /** Loop events in this phase whose critique did not pass. */
  reworkLoops: number;
}

/** A phase name that says nothing: not a loop event. */
const isNamedPhase = (phase: string | null): phase is string =>
  Boolean(phase) && phase !== 'unknown';

export async function getPhaseCosts(filter: AggregateFilter): Promise<PhaseCost[]> {
  const where = buildAnalyticsWhere(filter);
  const inAPhase = { loopPhase: { not: null } };
  const inARun = { ...inAPhase, loopRunId: { not: null } };

  const [sums, runs, rework] = await Promise.all([
    prisma.analyticsEvent.groupBy({
      by: ['loopPhase', 'origin'],
      where: { AND: [where, inAPhase] },
      _sum: { totalCost: true, totalTokens: true },
    }),
    prisma.analyticsEvent.groupBy({
      by: ['loopPhase', 'loopRunId'],
      where: { AND: [where, inARun] },
    }),
    prisma.analyticsEvent.groupBy({
      by: ['loopPhase'],
      where: { AND: [where, { ...inARun, metadata: { path: ['passed'], equals: false } }] },
      _count: { _all: true },
    }),
  ]);

  const phases = new Map<string, PhaseCost>();
  for (const g of sums) {
    if (!isNamedPhase(g.loopPhase)) continue;
    const phase = phases.get(g.loopPhase) ?? {
      phase: g.loopPhase,
      cost: 0,
      tokens: 0,
      totalRuns: runs.filter((r) => r.loopPhase === g.loopPhase).length,
      reworkLoops: rework.find((r) => r.loopPhase === g.loopPhase)?._count._all ?? 0,
    };
    phases.set(g.loopPhase, phase);
    // An agent's reported token counts are not counted as cost (see BILLED_LLM_CALLS).
    if (g.origin !== BILLED_ORIGIN) continue;
    phase.cost += g._sum.totalCost ?? 0;
    phase.tokens += g._sum.totalTokens ?? 0;
  }
  return [...phases.values()].sort((a, b) => b.cost - a.cost || a.phase.localeCompare(b.phase));
}
