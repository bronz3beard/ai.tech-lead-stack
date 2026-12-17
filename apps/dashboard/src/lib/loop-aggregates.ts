import type { StepMetric } from '@/components/dashboard/StepAnalyticsTable';
import { Prisma } from '@prisma/client';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { buildAnalyticsWhere } from './analytics-service';
import { computeStepMetrics } from './step-metrics';
import type { AggregateFilter } from './usage-aggregates';

/**
 * Analysis steps per run over every event in view that carries a step count. A run
 * counts once at its highest step total, which needs each event, so only the four
 * columns step counting reads are loaded.
 */
export async function getStepMetrics(filter: AggregateFilter): Promise<StepMetric[]> {
  const rows = await prisma.analyticsEvent.findMany({
    // DbNull on a path: the key is present (a JSON null included), as `!== undefined` was.
    where: { AND: [buildAnalyticsWhere(filter), { metadata: { path: ['totalSteps'], not: Prisma.DbNull } }] },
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
      by: ['loopPhase'],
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

  return sums
    .filter((g) => isNamedPhase(g.loopPhase))
    .map((g) => ({
      phase: g.loopPhase as string,
      cost: g._sum.totalCost ?? 0,
      tokens: g._sum.totalTokens ?? 0,
      totalRuns: runs.filter((r) => r.loopPhase === g.loopPhase).length,
      reworkLoops: rework.find((r) => r.loopPhase === g.loopPhase)?._count._all ?? 0,
    }))
    .sort((a, b) => b.cost - a.cost);
}
