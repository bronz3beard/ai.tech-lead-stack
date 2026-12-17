import { DashboardContent } from '@/components/dashboard/DashboardContent';
import { getProjectAccessFilter } from '@/lib/access';
import { loadAiImpact } from '@/lib/ai-impact-loader';
import { loadAristotleMetrics } from '@/lib/aristotle/metrics-loader';
import {
  DEFAULT_ANALYTICS_LIMIT,
  getAnalytics,
  parseLimitParam,
  resolveAnalyticsScope,
  TIMEFRAME_PRESETS,
} from '@/lib/analytics-service';
import { authOptions } from '@/lib/auth';
import { DateRange, describeDateRange, parseDateRange } from '@/lib/date-range';
import { countUnverified, getOutsideGroups, getSpendSummary } from '@/lib/usage-aggregates';
import { parseUsageFilter, USAGE_FILTER_OPTIONS } from '@/lib/usage-filter';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { loadAgenticHealth } from './agentic-health-loader';

/** URL params are untrusted input; anything that fails validation is ignored. */
const DashboardSearchParamsSchema = z.object({
  limit: z.string().trim().max(10).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  view: z.enum(['global', 'me']).optional(),
  project: z.string().trim().max(200).optional(),
  /** `1`: only events with no project (the outside view). */
  outside: z.literal('1').optional(),
});

export type DashboardSearchParams = Record<
  string,
  string | string[] | undefined
>;

/** Describes the rows getAnalytics returns for these inputs, so each card can state its window. */
function describeWindow({
  limit,
  timeframe,
  dateRange,
}: {
  limit: number | undefined;
  timeframe: string | undefined;
  dateRange: DateRange;
}): string {
  const cap = limit && !Number.isNaN(limit) ? limit : DEFAULT_ANALYTICS_LIMIT;
  const rows =
    limit === -1 ? 'All runs' : `Latest ${cap.toLocaleString()} runs`;
  // Mirrors getAnalytics: an explicit date range replaces the timeframe preset.
  const preset =
    timeframe && TIMEFRAME_PRESETS.includes(timeframe)
      ? `timeframe '${timeframe}'`
      : undefined;
  const period = describeDateRange(dateRange) ?? preset;
  return period ? `${rows}, ${period}` : rows;
}

/** The spend panel aggregates every row in the window, so only the period is described. */
function describeSpendWindow({
  timeframe,
  dateRange,
}: {
  timeframe: string | undefined;
  dateRange: DateRange;
}): string {
  const preset =
    timeframe && TIMEFRAME_PRESETS.includes(timeframe)
      ? `timeframe '${timeframe}'`
      : undefined;
  return describeDateRange(dateRange) ?? preset ?? 'All time';
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<DashboardSearchParams>;
}) {
  const session = await getServerSession(authOptions);

  if (!session || !session.user) {
    redirect('/signin');
  }

  const userEmail = session.user.email;
  if (!userEmail) {
    redirect('/signin');
  }

  const user = await prisma.user.findUnique({ where: { email: userEmail } });
  const resolvedUserId = user ? user.id : userEmail;

  const rawParams = await searchParams;
  const parsedParams = DashboardSearchParamsSchema.safeParse(rawParams);
  const usageFilter = parseUsageFilter(rawParams);
  const { limit, view, project: projectParam, from, to, outside: outsideParam } = parsedParams.success
    ? parsedParams.data
    : {};
  const outside = outsideParam === '1';
  // Events outside your projects have no project, so a project choice does not apply there.
  const project = outside ? undefined : projectParam;
  const dateRange = parseDateRange({ from, to });
  const filterByUser = view === 'me';
  const { limit: parsedLimit, timeframe } = parseLimitParam(limit);

  const accessUser = {
    id: resolvedUserId,
    role: user?.role || 'DEVELOPER',
    email: user?.email,
  };
  const scope = await resolveAnalyticsScope(accessUser);

  const traces = await getAnalytics({
    scope,
    userId: filterByUser ? resolvedUserId : undefined,
    userEmail: filterByUser ? userEmail : undefined,
    timeframe: timeframe,
    dateRange,
    projectName: project,
    filter: usageFilter,
    outside,
    limit: parsedLimit,
  });

  // Fetch only projects the user is authorized to see
  const authorizedProjects = await prisma.project.findMany({
    where: getProjectAccessFilter(session.user),
    orderBy: { name: 'asc' },
  });

  const projects = authorizedProjects.map((p) => ({
    id: p.id,
    name: p.name,
    ownerId: p.ownerId,
  }));

  const singleProject = project && project !== 'all' ? project : undefined;
  const aggregateFilter = {
    scope,
    user: filterByUser ? { userId: resolvedUserId, userEmail } : undefined,
    timeframe,
    dateRange,
    filter: usageFilter,
  };
  const [agenticHealth, spend, outsideGroups, unverifiedRuns, aiImpact, aristotle] = await Promise.all([
    loadAgenticHealth({ projectId: project }, accessUser, scope),
    getSpendSummary({ ...aggregateFilter, projectName: project, outside }),
    getOutsideGroups(aggregateFilter),
    countUnverified({ ...aggregateFilter, projectName: project, outside }),
    singleProject
      ? loadAiImpact({
          user: accessUser,
          projectName: singleProject,
          dateRange,
        })
      : Promise.resolve(undefined),
    // Every user's Aristotle sessions: an admin-only view.
    user?.role === 'ADMIN'
      ? loadAristotleMetrics({ userId: user.id, allUsers: true })
      : Promise.resolve(undefined),
  ]);

  return (
    <DashboardContent
      traces={traces}
      projects={projects}
      agenticHealth={agenticHealth}
      dataWindow={describeWindow({ limit: parsedLimit, timeframe, dateRange })}
      spend={spend}
      aiImpact={aiImpact}
      aristotle={aristotle}
      spendScopeLabel={describeSpendWindow({ timeframe, dateRange })}
      usageFilter={usageFilter}
      usageFilterOptions={USAGE_FILTER_OPTIONS}
      outside={outside}
      outsideGroups={outsideGroups}
      unverifiedRuns={unverifiedRuns}
      titlePrefix={filterByUser ? 'My Authenticated' : 'Global Telemetry'}
    />
  );
}
