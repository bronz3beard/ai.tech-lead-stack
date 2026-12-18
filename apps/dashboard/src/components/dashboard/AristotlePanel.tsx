import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { AristotleMetricsReport } from '@/lib/aristotle/metrics-loader';
import Link from 'next/link';

/** A rate with nothing behind it yet is shown as a dash, never as 0%. */
function percent(value: number | null): string {
  return value === null ? '–' : `${Math.round(value * 100)}%`;
}

interface PanelRow {
  label: string;
  sessions: number;
  /** Sessions with a verdict: the base of the two outcome rates. */
  rated: number;
  resolvedRate: number | null;
  discoveredRate: number | null;
  /** Replies checked against the skill's rules. */
  checkedTurns: number;
  compliantTurnRate: number | null;
}

function rowsOf(report: AristotleMetricsReport): PanelRow[] {
  const web = (
    label: string,
    key: keyof AristotleMetricsReport['byLocation']
  ): PanelRow => {
    const metrics = report.byLocation[key];
    return {
      label,
      sessions: metrics.sessions,
      rated: metrics.ratedSessions,
      resolvedRate: metrics.resolvedRate,
      discoveredRate: metrics.discoveredRate,
      checkedTurns: metrics.assistantTurns,
      compliantTurnRate: metrics.compliantTurnRate,
    };
  };

  return [
    web('Web page · cloud model', 'cloud'),
    web('Web page · local model', 'local'),
    // Sessions stored before the location was recorded; hidden once there are none.
    ...(report.byLocation.unknown.sessions > 0
      ? [web('Web page · model not recorded', 'unknown')]
      : []),
    {
      label: 'Editors · reported outcome',
      sessions: report.editor.sessions,
      rated: report.editor.sessions,
      resolvedRate: report.editor.resolvedRate,
      discoveredRate: report.editor.discoveredRate,
      checkedTurns: report.editor.checkedTurns,
      compliantTurnRate: report.editor.compliantTurnRate,
    },
  ];
}

function topViolations(report: AristotleMetricsReport): [string, number][] {
  const totals: Record<string, number> = { ...report.metrics.violationCounts };
  for (const [rule, count] of Object.entries(report.editor.violationCounts)) {
    totals[rule] = (totals[rule] ?? 0) + count;
  }
  return Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
}

/**
 * Admin view of the Aristotle skill: is it useful (did people get to an
 * answer?) and does it keep its own rules, split by surface and by where the
 * model ran. Not tied to the dashboard's project or date filters.
 */
export function AristotlePanel({ report }: { report: AristotleMetricsReport }) {
  const rows = rowsOf(report);
  const violations = topViolations(report);
  const loads = report.editorSkillLoads;
  const editorAt = report.editor.sessionsByLocation;

  return (
    <Card className="border-slate-800 bg-slate-900/50 backdrop-blur-xl shadow-2xl overflow-hidden">
      <CardHeader>
        <CardTitle className="text-2xl font-bold text-white">
          Aristotle: usefulness and rule-keeping
        </CardTitle>
        <p className="text-slate-400">
          Every user, all time
          {report.capped ? ' (newest 1,000 web sessions)' : ''}. Not affected
          by the filters above. Verdicts are what users said about their own
          session: a measure of satisfaction, not of what they learned. The
          Aristotle page has no project, so its model calls and spend are
          counted only under Events outside your projects.{' '}
          <Link href="/skills/aristotle" className="text-indigo-400 underline">
            Open Aristotle
          </Link>
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-900/50">
              <TableRow className="border-slate-800 hover:bg-slate-900/50">
                <TableHead className="text-slate-300 font-semibold">
                  Where it ran
                </TableHead>
                <TableHead className="text-slate-300 font-semibold text-right">
                  Sessions
                </TableHead>
                <TableHead className="text-slate-300 font-semibold text-right">
                  With a verdict
                </TableHead>
                <TableHead className="text-slate-300 font-semibold text-right">
                  Said they got an answer
                </TableHead>
                <TableHead className="text-slate-300 font-semibold text-right">
                  Said they worked it out
                </TableHead>
                <TableHead className="text-slate-300 font-semibold text-right">
                  Replies checked
                </TableHead>
                <TableHead className="text-slate-300 font-semibold text-right">
                  Kept every rule
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={row.label}
                  className="border-slate-800 hover:bg-slate-800/50 transition-colors"
                >
                  <TableCell className="font-medium text-slate-200">
                    {row.label}
                  </TableCell>
                  <TableCell className="text-slate-300 text-right">
                    {row.sessions}
                  </TableCell>
                  <TableCell className="text-slate-300 text-right">
                    {row.rated}
                  </TableCell>
                  <TableCell className="text-slate-300 text-right">
                    {percent(row.resolvedRate)}
                  </TableCell>
                  <TableCell className="text-slate-300 text-right">
                    {percent(row.discoveredRate)}
                  </TableCell>
                  <TableCell className="text-slate-300 text-right">
                    {row.checkedTurns}
                  </TableCell>
                  <TableCell className="text-slate-300 text-right">
                    {percent(row.compliantTurnRate)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <dl className="grid gap-3 text-sm md:grid-cols-2">
          <div>
            <dt className="text-slate-400">Skill loads in editors</dt>
            <dd className="text-slate-200">
              {loads.cloud} cloud · {loads.local} local · {loads.unknown} model
              not named
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">
              Editor sessions that reported an outcome
            </dt>
            <dd className="text-slate-200">
              {editorAt.cloud} cloud · {editorAt.local} local ·{' '}
              {editorAt.unknown} model not named
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">
              Second-model audit agrees with the user
            </dt>
            <dd className="text-slate-200">
              {report.judge.audited === 0
                ? 'No session audited yet (pnpm run aristotle:audit)'
                : `${report.judge.agreed} of ${report.judge.audited} (${percent(report.judge.agreementRate)})`}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">
              Web replies rewritten before sending
            </dt>
            <dd className="text-slate-200">
              {report.metrics.assistantTurns === 0
                ? 'No reply recorded yet'
                : `${report.metrics.rewrittenTurns} of ${report.metrics.assistantTurns} · ${report.metrics.cutTurns} had a question cut by code`}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Rules broken most often</dt>
            <dd className="text-slate-200">
              {violations.length === 0
                ? 'None recorded'
                : violations
                    .map(([rule, count]) => `${rule} (${count})`)
                    .join(' · ')}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
