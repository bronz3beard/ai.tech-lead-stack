import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import type { Prisma } from '@prisma/client';
import { getProjectAccessFilter } from './access';
import type { DateRange } from './date-range';
import { normalizeProjectName } from '@zenithfoundry/tech-lead-stack/trace-utils';
import { usageFilterWhere, type UsageFilter } from './usage-filter';

export interface TraceData {
  id: string;
  name: string;
  timestamp: string;
  sessionId?: string;
  projectName: string | null;
  model: string;
  agent: string;
  duration?: number;
  status?: string;
  metadata?: Record<string, unknown>;
  totalCost?: number;
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  actorType?: string | null;
  autonomy?: string | null;
  loopRunId?: string | null;
  loopPhase?: string | null;
  teamRole?: string | null;
  /** 'skill_invocation' | 'llm_generation' | 'tool_call' | 'loop_step'; null on rows not yet backfilled. */
  kind?: string | null;
  provider?: string | null;
  costIsEstimate?: boolean;
  cacheReadTokens?: number;
}

/**
 * Which events a caller may read. `null` means unrestricted (admin/superuser).
 * Otherwise the caller sees their own events plus events of projects they can access.
 */
export type AnalyticsAccessScope = {
  userId: string;
  projectNames: string[];
} | null;

/** Rows getAnalytics returns when no limit is given. The dashboard labels its window with this. */
export const DEFAULT_ANALYTICS_LIMIT = 1000;

/** Timeframe values getAnalytics applies; anything else is ignored. */
export const TIMEFRAME_PRESETS = ['1yr', '6mo', '3mo', '1mo', 'week', 'day', 'today'];

/**
 * The dashboard's `limit` URL parameter is a row count (`20`, `all`) or a
 * timeframe preset (`week`, `1yr`). Only digits are a count.
 */
export function parseLimitParam(param: string | undefined): {
  limit: number | undefined;
  timeframe: string | undefined;
} {
  if (!param) return { limit: undefined, timeframe: undefined };
  if (param === 'all') return { limit: -1, timeframe: undefined };
  if (/^\d+$/.test(param)) return { limit: Number(param), timeframe: undefined };
  return { limit: undefined, timeframe: param };
}

/** Resolves what a signed-in user may read: unrestricted for admins, else own + accessible projects. */
export async function resolveAnalyticsScope(user: {
  id: string;
  role: string;
  email?: string | null;
}): Promise<AnalyticsAccessScope> {
  const accessFilter = getProjectAccessFilter(user);
  if (Object.keys(accessFilter).length === 0) return null;

  const projects = await prisma.project.findMany({
    where: accessFilter,
    select: { name: true },
  });
  return {
    userId: user.id,
    projectNames: projects.map((p) => normalizeProjectName(p.name)),
  };
}

/** Lower-bound date for a timeframe preset, or undefined for unknown/'all'. */
function timeframeStart(timeframe: string | undefined, now = new Date()): Date | undefined {
  if (!timeframe || !TIMEFRAME_PRESETS.includes(timeframe)) return undefined;
  const fromDate = new Date(now);
  switch (timeframe) {
    case '1yr':
      fromDate.setFullYear(now.getFullYear() - 1);
      break;
    case '6mo':
      fromDate.setMonth(now.getMonth() - 6);
      break;
    case '3mo':
      fromDate.setMonth(now.getMonth() - 3);
      break;
    case '1mo':
      fromDate.setMonth(now.getMonth() - 1);
      break;
    case 'week':
      fromDate.setDate(now.getDate() - 7);
      break;
    case 'day':
      // Last 24 hours
      fromDate.setDate(now.getDate() - 1);
      break;
    case 'today':
      // Since midnight local time
      fromDate.setHours(0, 0, 0, 0);
      break;
  }
  return fromDate;
}

/** Rows written by test runs (`environment: 'test'`) never count. */
export const NOT_TEST_ROWS: Prisma.AnalyticsEventWhereInput = {
  environment: { not: 'test' },
};

/**
 * Every view counts only events in a project by default. An event has no project
 * when it named none, or named one its user cannot access (kept in
 * claimedProjectName); those show only in the outside view, never in a project's numbers.
 */
export const IN_A_PROJECT: Prisma.AnalyticsEventWhereInput = { projectName: { not: null } };
export const OUTSIDE_PROJECTS: Prisma.AnalyticsEventWhereInput = { projectName: null };

/**
 * Builds the AnalyticsEvent where-clause. Pure, so the access rules are unit-tested.
 * Every condition is AND-ed: no test rows, in a project (or outside, on request),
 * access scope, "my activity", project, time window and drill-down. The test-row
 * and project filters are here so every reader applies them.
 */
export function buildAnalyticsWhere(input: {
  scope: AnalyticsAccessScope;
  /** Restrict to one user's events ("My Activity"). */
  user?: { userId?: string; userEmail?: string };
  projectName?: string;
  timeframe?: string;
  dateRange?: DateRange;
  /** Drill-down: actor, origin, who started it, domain, skill. */
  filter?: UsageFilter;
  /** Only the events with no project (the outside view). */
  outside?: boolean;
  now?: Date;
}): Prisma.AnalyticsEventWhereInput {
  const and: Prisma.AnalyticsEventWhereInput[] = [
    NOT_TEST_ROWS,
    input.outside ? OUTSIDE_PROJECTS : IN_A_PROJECT,
  ];

  if (input.scope) {
    and.push({
      OR: [
        { userId: input.scope.userId },
        ...(input.scope.projectNames.length > 0
          ? [{ projectName: { in: input.scope.projectNames } }]
          : []),
      ],
    });
  }

  const { userId, userEmail } = input.user ?? {};
  if (userId || userEmail) {
    and.push({
      OR: [
        ...(userId ? [{ userId }] : []),
        ...(userEmail
          ? [{ metadata: { path: ['userEmail'], equals: userEmail } }]
          : []),
      ],
    });
  }

  if (input.projectName && input.projectName !== 'all') {
    and.push({ projectName: normalizeProjectName(input.projectName) });
  }

  const { from, to } = input.dateRange ?? {};
  if (from || to) {
    and.push({ createdAt: { ...(from && { gte: from }), ...(to && { lte: to }) } });
  } else {
    const start = timeframeStart(input.timeframe, input.now);
    if (start) and.push({ createdAt: { gte: start } });
  }

  and.push(...usageFilterWhere(input.filter ?? {}));

  return { AND: and };
}

type AnalyticsEventRow = Prisma.AnalyticsEventGetPayload<object>;

/** Maps a stored row to the shape the dashboard renders. */
export function toTraceData(event: AnalyticsEventRow): TraceData {
  const metadata = (event.metadata as Record<string, unknown> | null) ?? {};
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

  return {
    id: event.id,
    name: event.skillName || 'unnamed-trace',
    timestamp: event.createdAt.toISOString(),
    // A real grouping key, never the per-row trace id.
    sessionId: event.sessionId ?? str(metadata.chatId) ?? event.loopRunId ?? undefined,
    // The server-stamped column only: null means no project, never a guess.
    projectName: event.projectName,
    model: event.model || 'unknown',
    agent: event.agent || 'unknown',
    duration: event.duration ?? undefined,
    status: event.status ?? undefined,
    metadata,
    totalCost: event.totalCost ?? 0,
    totalTokens: event.totalTokens ?? 0,
    inputTokens: event.promptTokens ?? 0,
    outputTokens: event.completionTokens ?? 0,
    actorType: event.actorType,
    autonomy: event.autonomy,
    loopRunId: event.loopRunId,
    loopPhase: event.loopPhase,
    teamRole: event.teamRole,
    kind: event.kind,
    provider: event.provider,
    costIsEstimate: event.costIsEstimate,
    cacheReadTokens: event.cacheReadTokens ?? 0,
  };
}

export async function getAnalytics(filters: {
  /** Required: pass `null` only for admins/superusers. */
  scope: AnalyticsAccessScope;
  userId?: string;
  userEmail?: string;
  timeframe?: string;
  /** Explicit date-picker range; takes precedence over `timeframe`. */
  dateRange?: DateRange;
  projectName?: string;
  filter?: UsageFilter;
  outside?: boolean;
  limit?: number;
}): Promise<TraceData[]> {
  let resolvedUserId = filters.userId;

  // If we have an email but no CUID, try to find the user to get the CUID
  // This ensures we can match standard userId fields in AnalyticsEvent
  if (filters.userEmail && !resolvedUserId) {
    const user = await prisma.user.findUnique({
      where: { email: filters.userEmail },
      select: { id: true },
    });
    if (user) resolvedUserId = user.id;
  }

  const where = buildAnalyticsWhere({
    scope: filters.scope,
    user: { userId: resolvedUserId, userEmail: filters.userEmail },
    projectName: filters.projectName,
    timeframe: filters.timeframe,
    dateRange: filters.dateRange,
    filter: filters.filter,
    outside: filters.outside,
  });

  try {
    const events = await prisma.analyticsEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: filters.limit === -1 ? undefined : filters.limit || DEFAULT_ANALYTICS_LIMIT, // -1 for all
    });

    return events.map(toTraceData);
  } catch (error) {
    console.error(
      '[AnalyticsService] Error fetching events from database:',
      error
    );
    return [];
  }
}
