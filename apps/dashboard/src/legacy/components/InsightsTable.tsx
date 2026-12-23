'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import type { SkillRow } from '@/legacy/lib/skill-table';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * `rows` are summed in the database over every event in view, already narrowed by
 * the dashboard's filter bar (actor, origin, domain...). This only formats them.
 */
export function InsightsTable({ rows }: { rows: SkillRow[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const skillHref = (skill: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('skill', skill);
    return `${pathname}?${params.toString()}`;
  };

  const tableData = rows.map((stats) => {
        const { name } = stats;
        const avgDurationValue =
          stats.events > 0 ? stats.totalDurationSec / stats.events : 0;

        const formattedDuration =
          avgDurationValue > 0
            ? avgDurationValue < 1
              ? `${(avgDurationValue * 1000).toFixed(0)}ms`
              : `${avgDurationValue.toFixed(2)}s`
            : 'N/A';

        const accuracy =
          stats.events > 0
            ? ((1 - stats.errors / stats.events) * 100).toFixed(1)
            : '100.0';

        // Cost and tokens are over the billed LLM calls only, so they divide by those calls.
        const perRunCost = stats.llmCalls > 0 ? stats.totalCostUsd / stats.llmCalls : 0;
        const totalCost = stats.totalCostUsd;

        const perRunTokens = stats.llmCalls > 0 ? stats.totalTokens / stats.llmCalls : 0;
        const totalTokens = stats.totalTokens;

        const displayPerRunCost = `$${perRunCost.toFixed(4)}`;
        const displayTotalCost = `$${totalCost.toFixed(4)}`;

        const displayPerRunTokens = `${Math.round(perRunTokens).toLocaleString()}`;
        const displayTotalTokens = `${Math.round(totalTokens).toLocaleString()}`;

        const modelList = stats.models.join(', ') || 'unknown';
        const isModelTruncated = modelList.length > 55;
        const displayModel = isModelTruncated 
          ? `${modelList.substring(0, 52)}...` 
          : modelList;

        return {
          name,
          events: stats.events,
          model: displayModel,
          fullModel: modelList,
          isModelTruncated,
          perRunCost: displayPerRunCost,
          totalCost: displayTotalCost,
          perRunTokens: displayPerRunTokens,
          totalTokens: displayTotalTokens,
          isLlmSkill: stats.isLlmSkill,
          hasPricingFallback: stats.hasPricingFallback,
          avgDuration: formattedDuration,
          accuracy: `${accuracy}%`,
        };
  });

  return (
    <div>
      {tableData.length === 0 ? (
        <div className="text-muted-foreground p-4 text-center">
          No data available to display.
        </div>
      ) : (
        <Table>
          <TableHeader>
        <TableRow>
          <TableHead className="w-[180px]">Skill Name</TableHead>
          <TableHead className="min-w-[200px]">Model</TableHead>
          <TableHead className="text-right">Events</TableHead>
          <TableHead className="text-right">Avg tokens per LLM call</TableHead>
          <TableHead className="text-right">Total LLM cost</TableHead>
          <TableHead className="text-right">LLM tokens</TableHead>
          <TableHead className="text-right">Avg Duration</TableHead>
          <TableHead className="text-right">Accuracy (Success Rate)</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tableData.map((row) => (
          <TableRow key={row.name}>
            <TableCell className="font-medium">
              <Link href={skillHref(row.name)} className="hover:underline" title={`Show only ${row.name}`}>
                {row.name}
              </Link>
            </TableCell>
            <TableCell>
              {row.isModelTruncated ? (
                <Tooltip text={row.fullModel}>
                   <span className="cursor-help border-b border-dotted border-muted-foreground/50">
                    {row.model}
                  </span>
                </Tooltip>
              ) : (
                row.model
              )}
            </TableCell>
            <TableCell className="text-right">{row.events}</TableCell>
            <TableCell className="text-right">{row.perRunTokens}</TableCell>
            <TableCell className="text-right text-emerald-400 font-medium">
              {row.hasPricingFallback ? (
                <Tooltip text="Cost estimated using fallback pricing for unrecognized model">
                  <span className="border-b border-dotted border-emerald-400/50 cursor-help text-emerald-400">
                    {row.totalCost}*
                  </span>
                </Tooltip>
              ) : !row.isLlmSkill ? (
                <Tooltip text="No LLM call this dashboard made and priced. Skill loads run on the agent's own subscription, and calls an agent reports are not counted as cost.">
                  <span className="text-muted-foreground cursor-help">-</span>
                </Tooltip>
              ) : (
                row.totalCost
              )}
            </TableCell>
            <TableCell className="text-right">{row.totalTokens}</TableCell>
            <TableCell className="text-right">{row.avgDuration}</TableCell>
            <TableCell className="text-right">{row.accuracy}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
      )}
    </div>
  );
}
