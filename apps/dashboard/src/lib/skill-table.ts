import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { isSkillTrace, normalizeSkillName } from '@zenithfoundry/tech-lead-stack/trace-utils';
import { buildAnalyticsWhere } from './analytics-service';
import type { AggregateFilter } from './usage-aggregates';

/** One row of the per-skill table, summed in the database over every event in view. */
export interface SkillRow {
  name: string;
  executions: number;
  /** Events the server recorded with status ERROR. */
  errors: number;
  totalCostUsd: number;
  totalTokens: number;
  /** Seconds, summed over the events that recorded a duration. */
  totalDurationSec: number;
  /** True when any event was an LLM call, so the cost column applies. */
  isLlmSkill: boolean;
  /** True when any cost was priced at a fallback rate for a model with no price. */
  hasPricingFallback: boolean;
  models: string[];
  agents: string[];
}

const NO_SKILL = 'unnamed-trace';

/** The table's name for a stored skill name: a legacy `skill:` prefix folds into the bare name. */
function tableName(stored: string): string {
  return normalizeSkillName(stored.startsWith('skill:') ? stored.slice('skill:'.length) : stored);
}

const known = (value: string | null): value is string => Boolean(value) && value !== 'unknown';

export async function getSkillTable(filter: AggregateFilter): Promise<SkillRow[]> {
  const where = buildAnalyticsWhere(filter);
  const [sums, errors, fallbacks] = await Promise.all([
    prisma.analyticsEvent.groupBy({
      by: ['skillName', 'kind', 'model', 'agent'],
      where,
      _count: { _all: true },
      _sum: { totalCost: true, totalTokens: true, duration: true },
    }),
    prisma.analyticsEvent.groupBy({
      by: ['skillName'],
      where: { AND: [where, { status: 'ERROR' }] },
      _count: { _all: true },
    }),
    // pricingFallback is a server-set key; event ingest drops a sender's copy.
    prisma.analyticsEvent.groupBy({
      by: ['skillName'],
      where: { AND: [where, { metadata: { path: ['pricingFallback'], equals: true } }] },
      _count: { _all: true },
    }),
  ]);

  const rows = new Map<string, SkillRow & { modelSet: Set<string>; agentSet: Set<string> }>();
  for (const g of sums) {
    const stored = g.skillName ?? NO_SKILL;
    const name = tableName(stored);
    if (isSkillTrace(stored, name)) continue;
    const row = rows.get(name) ?? {
      name, executions: 0, errors: 0, totalCostUsd: 0, totalTokens: 0, totalDurationSec: 0,
      isLlmSkill: false, hasPricingFallback: false, models: [], agents: [],
      modelSet: new Set<string>(), agentSet: new Set<string>(),
    };
    rows.set(name, row);
    row.executions += g._count._all;
    row.totalCostUsd += g._sum.totalCost ?? 0;
    row.totalTokens += g._sum.totalTokens ?? 0;
    row.totalDurationSec += g._sum.duration ?? 0;
    if (g.kind === 'llm_generation') {
      row.isLlmSkill = true;
      if (known(g.model)) row.modelSet.add(g.model);
    }
    if (known(g.agent)) row.agentSet.add(g.agent);
  }
  for (const g of errors) {
    const row = rows.get(tableName(g.skillName ?? NO_SKILL));
    if (row) row.errors += g._count._all;
  }
  for (const g of fallbacks) {
    const row = rows.get(tableName(g.skillName ?? NO_SKILL));
    if (row) row.hasPricingFallback = true;
  }

  return [...rows.values()]
    .map(({ modelSet, agentSet, ...row }) => ({
      ...row,
      models: [...modelSet].sort(),
      agents: [...agentSet].sort(),
    }))
    .sort((a, b) => b.executions - a.executions);
}
