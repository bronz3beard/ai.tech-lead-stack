import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import type { Prisma } from '@prisma/client';
import { splitActors, type ActorSplit } from './actor';
import { splitStarters, type StarterSplit } from './started-by';
import {
  buildAnalyticsWhere,
  TIMEFRAME_PRESETS,
  type AnalyticsAccessScope,
} from './analytics-service';
import type { DateRange } from './date-range';
import type { UsageFilter } from './usage-filter';
import { bucketSum, utcDay, utcWeekStart, type CountPoint } from './time-buckets';

export type { CountPoint };

/** Window used for time series when the caller picks no dates. */
export const DEFAULT_SERIES_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface AggregateFilter {
  scope: AnalyticsAccessScope;
  /** "My Activity": only this user's events. */
  user?: { userId?: string; userEmail?: string };
  projectName?: string;
  /** A TIMEFRAME_PRESETS value; ignored when dateRange is set. */
  timeframe?: string;
  dateRange?: DateRange;
  /** Drill-down; buildAnalyticsWhere applies it. */
  filter?: UsageFilter;
  /** Only events with no project; see OUTSIDE_PROJECTS. */
  outside?: boolean;
}

/** Events with no project, for one claimed project name, origin and domain. */
export interface OutsideGroup {
  claimedProjectName: string | null;
  origin: string | null;
  domain: string | null;
  events: number;
  costUsd: number;
}


export interface AdoptionSummary {
  skillsLoaded: number;
  llmCalls: number;
  /** Distinct session ids; legacy MCP rows recorded none, so older activity is undercounted. */
  sessions: number;
  projects: number;
  people: number;
  actorSplit: ActorSplit;
  /** Who started each skill load: the person, the agent, unverified, or no record. */
  starterSplit: StarterSplit;
  topSkills: CountPoint[];
  dailySkillLoads: CountPoint[];
  /** Skill loads and LLM calls per day. */
  dailyActivity: CountPoint[];
}

export interface SpendSummary {
  llmCalls: number;
  failedCalls: number;
  totalCostUsd: number;
  /** Spend priced from estimated usage or fallback rates. */
  estimatedCostUsd: number;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  /** Calls that reported cache usage; the denominator behind cacheHitRate. */
  cacheReportingCalls: number;
  /** Cache reads ÷ input tokens over calls that reported cache usage; null when none did. */
  cacheHitRate: number | null;
  sessions: number;
  byProvider: { provider: string; costUsd: number; calls: number }[];
  byProject: { projectName: string; costUsd: number; calls: number }[];
  byPerson: { person: string; costUsd: number; calls: number }[];
  weekly: CountPoint[];
}

/** buildAnalyticsWhere already excludes test rows, for every reader. */
function aggregateWhere(
  filter: AggregateFilter,
  extra: Prisma.AnalyticsEventWhereInput
): Prisma.AnalyticsEventWhereInput {
  return { AND: [buildAnalyticsWhere(filter), extra] };
}

/** Bounds a time series to the picked range, or to the last DEFAULT_SERIES_DAYS. */
function seriesWhere(filter: AggregateFilter, now = new Date()): AggregateFilter {
  if (filter.dateRange?.from || filter.dateRange?.to) return filter;
  if (filter.timeframe && TIMEFRAME_PRESETS.includes(filter.timeframe)) return filter;
  return { ...filter, dateRange: { from: new Date(now.getTime() - DEFAULT_SERIES_DAYS * DAY_MS) } };
}

async function countDistinct(
  where: Prisma.AnalyticsEventWhereInput,
  field: 'sessionId' | 'projectName' | 'userId'
): Promise<number> {
  const groups = await prisma.analyticsEvent.groupBy({
    by: [field],
    where: { AND: [where, { [field]: { not: null } }] },
  });
  return groups.length;
}

/** Activity is skill loads and LLM calls; tool calls and loop markers are parts of that work. */
const ACTIVITY: Prisma.AnalyticsEventWhereInput = {
  kind: { in: ['skill_invocation', 'llm_generation'] },
};

export async function getAdoptionSummary(filter: AggregateFilter): Promise<AdoptionSummary> {
  const activity = aggregateWhere(filter, ACTIVITY);
  const skillLoads = aggregateWhere(filter, { kind: 'skill_invocation' });

  const [byKind, byActor, byStarter, topSkills, sessions, projects, people, activityTimes] = await Promise.all([
    prisma.analyticsEvent.groupBy({ by: ['kind'], where: activity, _count: { _all: true } }),
    prisma.analyticsEvent.groupBy({ by: ['actorType'], where: activity, _count: { _all: true } }),
    prisma.analyticsEvent.groupBy({ by: ['invokedBy'], where: skillLoads, _count: { _all: true } }),
    prisma.analyticsEvent.groupBy({
      by: ['skillName'],
      where: skillLoads,
      _count: { skillName: true },
      orderBy: { _count: { skillName: 'desc' } },
      take: 10,
    }),
    countDistinct(activity, 'sessionId'),
    countDistinct(activity, 'projectName'),
    countDistinct(activity, 'userId'),
    prisma.analyticsEvent.findMany({
      where: aggregateWhere(seriesWhere(filter), ACTIVITY),
      select: { createdAt: true, kind: true },
    }),
  ]);

  const kindCount = (k: string) => byKind.find((g) => g.kind === k)?._count._all ?? 0;

  return {
    skillsLoaded: kindCount('skill_invocation'),
    llmCalls: kindCount('llm_generation'),
    sessions,
    projects,
    people,
    actorSplit: splitActors(byActor.map((g) => ({ actorType: g.actorType, count: g._count._all }))),
    starterSplit: splitStarters(byStarter.map((g) => ({ invokedBy: g.invokedBy, count: g._count._all }))),
    topSkills: topSkills.map((g) => ({ name: g.skillName ?? 'unknown', total: g._count.skillName })),
    dailySkillLoads: bucketSum(
      activityTimes
        .filter((r) => r.kind === 'skill_invocation')
        .map((r) => ({ at: r.createdAt, value: 1 })),
      utcDay
    ),
    dailyActivity: bucketSum(
      activityTimes.map((r) => ({ at: r.createdAt, value: 1 })),
      utcDay
    ),
  };
}

/** Runs in view that a command file says a person started, which nothing can check. */
export async function countUnverified(filter: AggregateFilter): Promise<number> {
  return prisma.analyticsEvent.count({ where: aggregateWhere(filter, { invokedBy: 'unverified' }) });
}

/**
 * Rows in view the server did not stamp: written by a client straight to the
 * database, so their actor, user and project are the sender's word. No card counts them.
 */
export async function countUnstamped(filter: AggregateFilter): Promise<number> {
  return prisma.analyticsEvent.count({ where: buildAnalyticsWhere({ ...filter, unstamped: true }) });
}

/** The outside view: every event with no project in the window, grouped, most events first. */
export async function getOutsideGroups(filter: AggregateFilter): Promise<OutsideGroup[]> {
  const groups = await prisma.analyticsEvent.groupBy({
    by: ['claimedProjectName', 'origin', 'domain'],
    where: buildAnalyticsWhere({ ...filter, outside: true }),
    _count: { _all: true },
    _sum: { totalCost: true },
  });
  return groups
    .map((g) => ({
      claimedProjectName: g.claimedProjectName,
      origin: g.origin,
      domain: g.domain,
      events: g._count._all,
      costUsd: g._sum.totalCost ?? 0,
    }))
    .sort((a, b) => b.events - a.events);
}

export async function getSpendSummary(filter: AggregateFilter): Promise<SpendSummary> {
  const llm = aggregateWhere(filter, { kind: 'llm_generation' });

  const [totals, failed, estimated, cache, sessions, byProvider, byProject, byUser, weekRows] =
    await Promise.all([
      prisma.analyticsEvent.aggregate({
        where: llm,
        _count: { _all: true },
        _sum: { totalCost: true, promptTokens: true, completionTokens: true, cacheReadTokens: true },
      }),
      prisma.analyticsEvent.count({ where: { AND: [llm, { status: 'ERROR' }] } }),
      prisma.analyticsEvent.aggregate({
        where: { AND: [llm, { costIsEstimate: true }] },
        _sum: { totalCost: true },
      }),
      prisma.analyticsEvent.aggregate({
        where: { AND: [llm, { cacheReadTokens: { not: null } }] },
        _count: { _all: true },
        _sum: { cacheReadTokens: true, promptTokens: true },
      }),
      countDistinct(llm, 'sessionId'),
      prisma.analyticsEvent.groupBy({
        by: ['provider'],
        where: llm,
        _count: { _all: true },
        _sum: { totalCost: true },
      }),
      prisma.analyticsEvent.groupBy({
        by: ['projectName'],
        where: llm,
        _count: { _all: true },
        _sum: { totalCost: true },
      }),
      prisma.analyticsEvent.groupBy({
        by: ['userId'],
        where: llm,
        _count: { _all: true },
        _sum: { totalCost: true },
      }),
      prisma.analyticsEvent.findMany({
        where: aggregateWhere(seriesWhere(filter), { kind: 'llm_generation' }),
        select: { createdAt: true, totalCost: true },
      }),
    ]);

  const userIds = byUser.map((g) => g.userId).filter((id): id is string => Boolean(id));
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const personLabel = (id: string | null) => {
    if (!id) return 'Unattributed';
    const u = users.find((x) => x.id === id);
    return u?.name || u?.email || 'Unknown user';
  };

  const cacheInput = cache._sum.promptTokens ?? 0;
  const byCost = <T extends { costUsd: number }>(rows: T[]) =>
    rows.sort((a, b) => b.costUsd - a.costUsd);

  return {
    llmCalls: totals._count._all,
    failedCalls: failed,
    totalCostUsd: totals._sum.totalCost ?? 0,
    estimatedCostUsd: estimated._sum.totalCost ?? 0,
    promptTokens: totals._sum.promptTokens ?? 0,
    completionTokens: totals._sum.completionTokens ?? 0,
    cacheReadTokens: totals._sum.cacheReadTokens ?? 0,
    cacheReportingCalls: cache._count._all,
    cacheHitRate: cacheInput > 0 ? (cache._sum.cacheReadTokens ?? 0) / cacheInput : null,
    sessions,
    byProvider: byCost(
      byProvider.map((g) => ({
        provider: g.provider ?? 'unknown',
        costUsd: g._sum.totalCost ?? 0,
        calls: g._count._all,
      }))
    ),
    byProject: byCost(
      byProject.map((g) => ({
        projectName: g.projectName ?? 'No project',
        costUsd: g._sum.totalCost ?? 0,
        calls: g._count._all,
      }))
    ),
    byPerson: byCost(
      byUser.map((g) => ({
        person: personLabel(g.userId),
        costUsd: g._sum.totalCost ?? 0,
        calls: g._count._all,
      }))
    ),
    weekly: bucketSum(
      weekRows.map((r) => ({ at: r.createdAt, value: r.totalCost ?? 0 })),
      utcWeekStart
    ),
  };
}
