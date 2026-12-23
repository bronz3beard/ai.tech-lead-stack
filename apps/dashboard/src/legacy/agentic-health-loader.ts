import { z } from 'zod';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import {
  buildAnalyticsWhere,
  timeframeStart,
  type AnalyticsAccessScope,
} from '@/legacy/lib/analytics-service';
import { utcWeekStart } from '@/lib/time-buckets';
import { classifyActor } from '@/legacy/lib/actor';
import {
  autonomousWorkRatio,
  autonomyDepth,
  evaluatorRejectionRate,
  verdictEvents,
  classifyEvaluatorHealth,
  convergence,
  humanTouchpointsPerRun,
  frictionRate,
  costPerPassedPlan,
  EvaluatorHealthClassification,
  ConvergenceMetrics,
} from '@/legacy/lib/agentic-metrics';
import { Prisma, ReflexionRun, Role } from '@prisma/client';

export const AgenticHealthParamsSchema = z.object({
  projectId: z.string().optional().nullable(),
  /** ISO timestamps; the page passes its parsed date range, so both ends match the other cards. */
  from: z.string().optional().nullable(),
  to: z.string().optional().nullable(),
  /** A TIMEFRAME_PRESETS value; ignored when from or to is set, as on the other cards. */
  timeframe: z.string().optional().nullable(),
});

export type AgenticHealthParams = z.infer<typeof AgenticHealthParamsSchema>;

export interface AgenticHealthSummary {
  autonomousWorkRatio: number;
  autonomyDepth: number;
  evaluatorRejectionRate: number;
  evaluatorHealth: EvaluatorHealthClassification;
  convergence: ConvergenceMetrics;
  humanTouchpointsPerRun: number;
  frictionRate: number;
  costPerPassedPlan: number;
  eventsCount: number;
  runsCount: number;
  weeklyAWR: { date: string; awr: number }[];
  runs: ReflexionRun[];
}

export async function loadAgenticHealth(
  params: unknown,
  user: { id: string; role: Role; email?: string | null },
  scope: AnalyticsAccessScope
): Promise<AgenticHealthSummary> {
  // `projectId` carries the project *name* from the dashboard URL (?project=).
  const { projectId, from, to, timeframe } = AgenticHealthParamsSchema.parse(params);

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (from) dateFilter.gte = new Date(from);
  if (to) dateFilter.lte = new Date(to);
  // Runs follow the same window as events: the dates, else the timeframe preset.
  if (!from && !to) {
    const start = timeframeStart(timeframe ?? undefined);
    if (start) dateFilter.gte = start;
  }

  const eventWhere = {
    AND: [
      buildAnalyticsWhere({
        scope,
        projectName: projectId ?? undefined,
        dateRange: { from: dateFilter.gte, to: dateFilter.lte },
      }),
      { environment: { not: 'test' } },
    ],
  };

  // We explicitly fetch ALL events to compute the ratio of AGENT vs HUMAN correctly.
  const events = await prisma.analyticsEvent.findMany({
    where: eventWhere,
    orderBy: { createdAt: 'asc' },
  });

  // Non-admins see only their own runs. A picked project shows only the runs started
  // in it (ReflexionRun.projectId); runs with no project show only under all projects.
  const runWhere: Prisma.ReflexionRunWhereInput = {};
  if (Object.keys(dateFilter).length > 0) runWhere.createdAt = dateFilter;
  if (user.role !== Role.ADMIN) {
      runWhere.userId = user.id;
  }
  if (projectId && projectId !== 'all') runWhere.project = { name: projectId };

  const runs = await prisma.reflexionRun.findMany({
    where: runWhere,
    orderBy: { createdAt: 'desc' },
  });

  // Autonomy ratios count units of work (skill loads, LLM calls). Tool calls and
  // loop markers would let one reflexion run outweigh dozens of human turns.
  const workEvents = events.filter(
    (e) => e.kind === 'skill_invocation' || e.kind === 'llm_generation'
  );
  const awr = autonomousWorkRatio(workEvents);
  const ad = autonomyDepth(workEvents);
  const err = evaluatorRejectionRate(events);
  const critiqueCount = verdictEvents(events).length;
  const health = classifyEvaluatorHealth(err, critiqueCount);
  const conv = convergence(runs);
  const htr = humanTouchpointsPerRun(events);
  const fr = frictionRate(events);
  const cpp = costPerPassedPlan(runs);

  // Calculate Weekly AWR
  const weeklyBuckets: Record<string, { total: number; agent: number }> = {};

  for (const event of workEvents) {
    const key = utcWeekStart(event.createdAt);

    if (!weeklyBuckets[key]) {
      weeklyBuckets[key] = { total: 0, agent: 0 };
    }
    weeklyBuckets[key].total++;
    if (classifyActor(event.actorType) === 'agent') {
      weeklyBuckets[key].agent++;
    }
  }

  const weeklyAWR = Object.entries(weeklyBuckets)
    .map(([date, counts]) => ({
      date,
      awr: counts.agent / counts.total,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    autonomousWorkRatio: awr,
    autonomyDepth: ad,
    evaluatorRejectionRate: err,
    evaluatorHealth: health,
    convergence: conv,
    humanTouchpointsPerRun: htr,
    frictionRate: fr,
    costPerPassedPlan: cpp,
    eventsCount: events.length,
    runsCount: runs.length,
    weeklyAWR,
    runs,
  };
}
