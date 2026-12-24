import { labEnabled } from '@/lab-flag';
import { DashboardContent } from '@/legacy/components/DashboardContent';
import { getProjectAccessFilter } from '@/lib/access';
import { loadAiImpact } from '@/legacy/lib/ai-impact-loader';
import { loadAristotleMetrics } from '@/lib/aristotle/metrics-loader';
import { resolveAnalyticsScope, TIMEFRAME_PRESETS } from '@/legacy/lib/analytics-service';
import { authOptions } from '@/lib/auth';
import { DateRange, describeDateRange, parseDateRange } from '@/lib/date-range';
import { load } from '@/lib/loaded';
import {
  countUnstamped,
  countUnverified,
  DEFAULT_SERIES_DAYS,
  getAdoptionSummary,
  getOutsideGroups,
  getSpendSummary,
} from '@/legacy/lib/usage-aggregates';
import { getPhaseCosts, getStepMetrics } from '@/legacy/lib/loop-aggregates';
import { getSkillTable } from '@/legacy/lib/skill-table';
import { parseUsageFilter, USAGE_FILTER_OPTIONS } from '@/legacy/lib/usage-filter';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { loadAgenticHealth } from './agentic-health-loader';

/** URL params are untrusted input; anything that fails validation is ignored. */
const DashboardSearchParamsSchema = z.object({
  /**
   * A timeframe preset (`week`, `1yr`); any other value is ignored. Row counts here
   * (`20`, `all`) came from the old limit selector: every card now counts every row.
   */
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

/** The picked period (a date range or timeframe preset), or undefined when none is picked. */
function describePeriod({
  timeframe,
  dateRange,
}: {
  timeframe: string | undefined;
  dateRange: DateRange;
}): string | undefined {
  const preset =
    timeframe && TIMEFRAME_PRESETS.includes(timeframe)
      ? `timeframe '${timeframe}'`
      : undefined;
  return describeDateRange(dateRange) ?? preset;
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
  // Anything but a preset is ignored by buildAnalyticsWhere and describePeriod.
  const timeframe = limit;

  const accessUser = {
    id: resolvedUserId,
    role: user?.role || 'DEVELOPER',
    email: user?.email,
  };
  const scope = await resolveAnalyticsScope(accessUser);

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
  // Every card below counts every row in the view, in the database; none reads a loaded sample.
  const viewFilter = { ...aggregateFilter, projectName: project, outside };
  const period = describePeriod({ timeframe, dateRange });
  // Each card loads on its own: a failed query shows as that card's error, never as
  // zeros, and never takes the rest of the page down (#255).
  const [
    agenticHealth,
    adoption,
    skillRows,
    phaseCosts,
    stepMetrics,
    spend,
    outsideGroups,
    unverifiedRuns,
    unstampedRows,
    aiImpact,
    aristotle,
  ] = await Promise.all([
    load(
      'Agentic health',
      loadAgenticHealth(
        {
          projectId: project,
          from: dateRange.from?.toISOString(),
          to: dateRange.to?.toISOString(),
          timeframe,
        },
        accessUser,
        scope
      )
    ),
    load('The totals and charts', getAdoptionSummary(viewFilter)),
    load('The skill table', getSkillTable(viewFilter)),
    load('Phase cost', getPhaseCosts(viewFilter)),
    load('Analysis steps', getStepMetrics(viewFilter)),
    load('Spend', getSpendSummary(viewFilter)),
    load('Events outside your projects', getOutsideGroups(aggregateFilter)),
    load('The unverified-runs count', countUnverified(viewFilter)),
    load('The not-counted rows', countUnstamped(viewFilter)),
    // It reads pull requests with the user's GitHub token, and sign-in asks for
    // repository access only while the lab is on.
    singleProject && labEnabled()
      ? load('AI impact', loadAiImpact({ user: accessUser, projectName: singleProject, dateRange }))
      : undefined,
    // Every user's Aristotle sessions: an admin-only view.
    user?.role === 'ADMIN'
      ? load('Aristotle', loadAristotleMetrics({ userId: user.id, allUsers: true }))
      : undefined,
  ]);

  return (
    <DashboardContent
      projects={projects}
      agenticHealth={agenticHealth}
      adoption={adoption}
      skillRows={skillRows}
      phaseCosts={phaseCosts}
      stepMetrics={stepMetrics}
      spend={spend}
      aiImpact={aiImpact}
      aristotle={aristotle}
      period={period ?? 'All time'}
      seriesPeriod={period ?? `Last ${DEFAULT_SERIES_DAYS} days`}
      usageFilter={usageFilter}
      usageFilterOptions={USAGE_FILTER_OPTIONS}
      outside={outside}
      outsideGroups={outsideGroups}
      unverifiedRuns={unverifiedRuns}
      unstampedRows={unstampedRows}
      titlePrefix={filterByUser ? 'My Authenticated' : 'Global Telemetry'}
    />
  );
}
