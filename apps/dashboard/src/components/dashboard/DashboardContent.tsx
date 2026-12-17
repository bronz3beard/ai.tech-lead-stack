'use client';

import type { AgenticHealthSummary } from '@/app/dashboard/agentic-health-loader';
import { DashboardDisclaimer } from '@/components/dashboard/DashboardDisclaimer';
import { DateRangePicker } from '@/components/dashboard/DateRangePicker';
import { InsightsTable } from '@/components/dashboard/InsightsTable';
import { ProjectSelector } from '@/components/dashboard/ProjectSelector';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart, LineChart } from '@/components/ui/chart';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { agentShare, unknownActorNote } from '@/lib/actor';
import type { AiImpactResult } from '@/lib/ai-impact-loader';
import type { AristotleMetricsReport } from '@/lib/aristotle/metrics-loader';
import type { PhaseCost } from '@/lib/loop-aggregates';
import type { SkillRow } from '@/lib/skill-table';
import type { AdoptionSummary, OutsideGroup, SpendSummary } from '@/lib/usage-aggregates';
import type { UsageFilter } from '@/lib/usage-filter';
import { Globe, SlidersHorizontal, User } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { AgenticHealthSection } from './AgenticHealthSection';
import { AiImpactPanel } from './AiImpactPanel';
import { AristotlePanel } from './AristotlePanel';
import { OutsideProjectsPanel } from './OutsideProjectsPanel';
import { PhaseCostPanel } from './PhaseCostPanel';
import { SpendPanel } from './SpendPanel';
import { StepAnalyticsTable, type StepMetric } from './StepAnalyticsTable';
import { UnverifiedEditorsBanner } from './UnverifiedEditorsBanner';
import { UsageFilterBar, type UsageFilterOptions } from './UsageFilterBar';

export function DashboardContent({
  projects,
  titlePrefix,
  agenticHealth,
  adoption,
  skillRows,
  phaseCosts,
  stepMetrics,
  spend,
  period,
  seriesPeriod,
  aiImpact,
  aristotle,
  usageFilter,
  usageFilterOptions,
  outside,
  outsideGroups,
  unverifiedRuns,
}: {
  projects: { id: string; name: string; ownerId: string | null }[];
  titlePrefix: string;
  agenticHealth?: AgenticHealthSummary;
  /** Tiles, top skills and timeline, counted in the database over every row in view. */
  adoption: AdoptionSummary;
  /** Per-skill totals, summed in the database over every row in view. */
  skillRows: SkillRow[];
  /** Reflexion cost per engine phase, summed in the database over every row in view. */
  phaseCosts: PhaseCost[];
  /** Analysis steps per run, over every event in view that carries a step count. */
  stepMetrics: StepMetric[];
  /** Aggregated in the database over the whole date range. */
  spend: SpendSummary;
  /** The period every total covers, e.g. "All time" or a date range. */
  period: string;
  /** The period the daily series covers; with no dates picked, the last 90 days. */
  seriesPeriod: string;
  /** BETA AI-vs-not comparison; only loaded when a single project is selected. */
  aiImpact?: AiImpactResult;
  /** Aristotle skill numbers for every user; only loaded for an admin. */
  aristotle?: AristotleMetricsReport;
  /** Drill-down already applied on the server to every card but agentic health. */
  usageFilter: UsageFilter;
  usageFilterOptions: UsageFilterOptions;
  /** True: every card shows only events with no project. */
  outside: boolean;
  outsideGroups: OutsideGroup[];
  /** Runs in view whose start a command file claimed for a person (invokedBy unverified). */
  unverifiedRuns: number;
}) {
  // Every card reads the TLS Postgres store, the single source of truth for telemetry,
  // and counts every row in view there; none is computed from a loaded sample.
  const totalsLabel = `Source: TLS store · ${period}`;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectedProject = searchParams.get('project') || 'all';
  const fromDate = searchParams.get('from') || '';
  const toDate = searchParams.get('to') || '';
  const currentView = searchParams.get('view') || 'global';

  // Draft state — changes here do NOT trigger navigation until Apply is clicked
  const [draftFrom, setDraftFrom] = useState(fromDate);
  const [draftTo, setDraftTo] = useState(toDate);

  const handleApplyFilters = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    updateFilters({ from: draftFrom, to: draftTo });
  };

  const updateFilters = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (value === null || value === '') {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      });
      router.push(`${pathname}?${params.toString()}`);
    },
    [router, pathname, searchParams]
  );

  const projectNames = useMemo(() => {
    return projects.map((p) => p.name).sort();
  }, [projects]);

  const actors = adoption.actorSplit;
  const share = agentShare(actors);

  const displayTitle = outside
    ? 'Events outside your projects'
    : !selectedProject || selectedProject === 'all'
      ? 'All Projects'
      : selectedProject;

  return (
    <div className="flex flex-col min-h-screen bg-background p-8 text-foreground">
      <div className="max-w-6xl mx-auto w-full space-y-8">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="space-y-4">
            <div className="space-y-2">
              <h1 className="text-4xl font-bold tracking-tight text-foreground">
                {titlePrefix} Dashboard
              </h1>
              <p className="text-muted text-lg">
                Viewing telemetry data for:{' '}
                <span className="font-semibold text-emerald-500">
                  {displayTitle}
                </span>
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground ml-1">
                Data Scope
              </p>
              <Tabs
                value={currentView}
                onValueChange={(v) => updateFilters({ view: v })}
                className="w-[300px]"
              >
                <TabsList className="grid w-full grid-cols-2 bg-card/40 border border-border/60">
                  <TabsTrigger value="global" className="gap-2">
                    <Globe className="h-4 w-4" />
                    Global
                  </TabsTrigger>
                  <TabsTrigger value="me" className="gap-2">
                    <User className="h-4 w-4" />
                    My Activity
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </div>
          <form
            onSubmit={handleApplyFilters}
            aria-label="Dashboard filters"
            className="flex flex-col gap-2"
          >
            <p className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground ml-1">
              Filters
            </p>
            <div className="flex flex-wrap items-end gap-3 bg-card/40 backdrop-blur-sm border border-border/60 rounded-xl px-4 py-3 shadow-sm">
              <DateRangePicker
                from={draftFrom}
                to={draftTo}
                onRangeChange={(from, to) => {
                  setDraftFrom(from);
                  setDraftTo(to);
                }}
                className="gap-3"
              />

              <div className="flex flex-col justify-end pb-0.5 w-full">
                <Button type="submit" size="lg" className="h-10 gap-2 px-5">
                  <SlidersHorizontal className="h-4 w-4" />
                  Apply
                </Button>
              </div>
            </div>
          </form>

          <div className="flex flex-col gap-2">
            <p className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground ml-1">
              Project Selection
            </p>
            <div className="flex items-start bg-card/40 backdrop-blur-sm border border-border/60 rounded-xl px-4 py-3 shadow-sm min-w-[280px]">
              <div className="flex flex-col w-full">
                <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold mb-1 ml-1">
                  Project
                </label>
                <ProjectSelector
                  projects={projectNames}
                  selectedProject={selectedProject}
                  onSelectProject={(project) => updateFilters({ project })}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 bg-card/40 border border-border/60 rounded-xl px-4 py-3">
          <UsageFilterBar options={usageFilterOptions} values={usageFilter} />
          <p className="text-xs text-muted-foreground ml-1">
            Narrows the tiles, charts, tables and spend below. Agentic health is not filtered.
          </p>
        </div>

        <UnverifiedEditorsBanner count={unverifiedRuns} />

        <OutsideProjectsPanel groups={outsideGroups} outside={outside} />

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <StatTile
            title="Skills Loaded"
            value={adoption.skillsLoaded.toLocaleString()}
            detail="Skill files served to agents and chat"
            scopeLabel={totalsLabel}
          />
          <StatTile
            title="Sessions"
            value={adoption.sessions.toLocaleString()}
            detail="Distinct chat, loop and agent sessions"
            scopeLabel={totalsLabel}
          />
          <StatTile
            title="LLM Calls"
            value={adoption.llmCalls.toLocaleString()}
            detail="Chat answers and reflexion phases this stack paid for"
            scopeLabel={totalsLabel}
          />
          <StatTile
            title="Run by an Agent"
            value={share === null ? '–' : `${(share * 100).toFixed(1)}%`}
            detail={`${actors.agent.toLocaleString()} agent of ${(actors.agent + actors.human).toLocaleString()} skill loads and LLM calls${unknownActorNote(actors.unknown)}`}
            scopeLabel={totalsLabel}
          />
        </div>

        <div className="grid gap-6 md:grid-cols-1 lg:grid-cols-7">
          <Card className="lg:col-span-12">
            <CardHeader>
              <CardTitle className="text-lg font-semibold">
                Most Used Skills
              </CardTitle>
              <p className="text-sm text-muted">{totalsLabel}</p>
            </CardHeader>
            <CardContent className="pl-2 pb-6">
              <BarChart data={adoption.topSkills.slice(0, 5)} />
            </CardContent>
          </Card>

          <Card className="lg:col-span-12">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg font-semibold">
                Activity Timeline
              </CardTitle>
              <p className="text-base text-muted">
                Skill loads and LLM calls per day (UTC). Source: TLS store · {seriesPeriod}
              </p>
            </CardHeader>
            <CardContent className="pl-2 pb-6">
              <LineChart data={adoption.dailyActivity} />
            </CardContent>
          </Card>

          <Card className="lg:col-span-12 overflow-hidden border-none shadow-lg outline-1 outline-border">
            <CardHeader className="pb-3 bg-muted/30">
              <CardTitle className="text-lg font-semibold">
                Detailed Trace Analytics
              </CardTitle>
              <p className="text-sm text-muted">
                Granular performance and token cost metrics for each execution.{' '}
                {totalsLabel}
              </p>
            </CardHeader>
            <CardContent className="p-0">
              <InsightsTable rows={skillRows} />
            </CardContent>
          </Card>
        </div>

        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">
              Analysis Steps per Run
            </CardTitle>
            <p className="text-sm text-muted">
              Reflexion runs count once at their final revision; each web-chat
              analysis turn is one run. {totalsLabel}
            </p>
          </CardHeader>
          <CardContent>
            <StepAnalyticsTable metrics={stepMetrics} />
          </CardContent>
        </Card>

        <PhaseCostPanel phases={phaseCosts} />

        <SpendPanel spend={spend} scopeLabel={period} />

        {aiImpact && <AiImpactPanel result={aiImpact} />}

        {aristotle && <AristotlePanel report={aristotle} />}

        {agenticHealth && <AgenticHealthSection summary={agenticHealth} />}

        <DashboardDisclaimer />
      </div>
    </div>
  );
}

function StatTile({
  title,
  value,
  detail,
  scopeLabel,
}: {
  title: string;
  value: string;
  detail: string;
  scopeLabel: string;
}) {
  return (
    <Card className="bg-card">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-lg font-semibold">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-bold">{value}</p>
        <p className="text-xs text-muted mt-1">{detail}</p>
        <p className="text-xs text-muted mt-1">{scopeLabel}</p>
      </CardContent>
    </Card>
  );
}
