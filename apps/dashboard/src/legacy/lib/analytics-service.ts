import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import type { Prisma } from '@prisma/client';
import { getProjectAccessFilter } from '@/lib/access';
import type { DateRange } from '@/lib/date-range';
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

/** Timeframe values buildAnalyticsWhere applies; anything else is ignored. */
export const TIMEFRAME_PRESETS = ['1yr', '6mo', '3mo', '1mo', 'week', 'day', 'today'];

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
export function timeframeStart(timeframe: string | undefined, now = new Date()): Date | undefined {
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
 * Only rows the server stamped count. The server sets `origin` (web or mcp) on
 * every row it writes, so a row without one came from a client that wrote to the
 * database itself and chose its own actor, user and project: nothing in it can be
 * checked. Those rows are shown only as a separate count, never in a number.
 */
export const SERVER_STAMPED: Prisma.AnalyticsEventWhereInput = { origin: { not: null } };
export const UNSTAMPED: Prisma.AnalyticsEventWhereInput = { origin: null };

/**
 * Spend counts only LLM calls the dashboard made itself (origin `web`): it priced
 * them from the provider's own token counts. An agent's MCP server reports its calls
 * (origin `mcp`) with token counts nobody can check, so those rows are kept and shown
 * as reported, never added to spend.
 */
export const BILLED_ORIGIN = 'web';
export const BILLED_LLM_CALLS: Prisma.AnalyticsEventWhereInput = { kind: 'llm_generation', origin: BILLED_ORIGIN };
export const REPORTED_LLM_CALLS: Prisma.AnalyticsEventWhereInput = { kind: 'llm_generation', origin: 'mcp' };

/**
 * Builds the AnalyticsEvent where-clause. Pure, so the access rules are unit-tested.
 * Every condition is AND-ed: no test rows, in a project (or outside, on request),
 * server-stamped (or only the unstamped rows, on request), access scope, "my activity", project, time window and drill-down. The test-row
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
  /** Only the rows the server did not stamp, for the "not counted" line. */
  unstamped?: boolean;
  now?: Date;
}): Prisma.AnalyticsEventWhereInput {
  const and: Prisma.AnalyticsEventWhereInput[] = [
    NOT_TEST_ROWS,
    input.outside ? OUTSIDE_PROJECTS : IN_A_PROJECT,
    input.unstamped ? UNSTAMPED : SERVER_STAMPED,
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
