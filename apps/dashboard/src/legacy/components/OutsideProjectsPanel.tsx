'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { OutsideGroup } from '@/legacy/lib/usage-aggregates';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { VALUE_LABELS } from './UsageFilterBar';

const usd = (n: number) => `$${n.toFixed(4)}`;

/**
 * Events with no project (none named, or one the user cannot access) never count
 * in the project views. In those views this says how many were left out; in the
 * outside view it lists them by claimed project, origin and domain.
 */
export function OutsideProjectsPanel({ groups, outside }: { groups: OutsideGroup[]; outside: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const href = (show: boolean) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('project');
    if (show) params.set('outside', '1');
    else params.delete('outside');
    return `${pathname}?${params.toString()}`;
  };

  const events = groups.reduce((sum, g) => sum + g.events, 0);
  const cost = groups.reduce((sum, g) => sum + g.costUsd, 0);

  if (!outside) {
    if (events === 0) return null;
    return (
      <p role="status" className="rounded-xl border border-border/60 bg-card/40 px-4 py-3 text-sm">
        {events.toLocaleString()} events with no project ({usd(cost)} LLM cost) are not counted above.{' '}
        <Link href={href(true)} className="font-medium underline">
          Show events outside your projects
        </Link>
      </p>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-semibold">Events outside your projects</CardTitle>
        <p className="text-sm text-muted">
          Showing only events with no project: they named none, or named a project you cannot access (the
          claimed name). Every card below shows these events only.{' '}
          <Link href={href(false)} className="font-medium underline">
            Back to your projects
          </Link>
        </p>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Claimed project</TableHead>
              <TableHead>Came from</TableHead>
              <TableHead>Domain</TableHead>
              <TableHead className="text-right">Events</TableHead>
              <TableHead className="text-right">LLM cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => (
              <TableRow key={`${g.claimedProjectName}|${g.origin}|${g.domain}`}>
                <TableCell>{g.claimedProjectName ?? 'None given'}</TableCell>
                <TableCell>{g.origin ? (VALUE_LABELS[g.origin] ?? g.origin) : 'Not recorded'}</TableCell>
                <TableCell>{g.domain ?? 'Not a skill'}</TableCell>
                <TableCell className="text-right">{g.events.toLocaleString()}</TableCell>
                <TableCell className="text-right">{usd(g.costUsd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
