import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { isSkillTrace, normalizeSkillName } from '@zenithfoundry/tech-lead-stack/trace-utils';
import { BILLED_LLM_CALLS, BILLED_ORIGIN, buildAnalyticsWhere } from './analytics-service';
import type { AggregateFilter } from './usage-aggregates';

/** One row of the per-skill table, summed in the database over every event in view. */
export interface SkillRow {
  name: string;
  /** Every event of the skill, of any kind: the denominator of duration and success rate. */
  events: number;
  /** Events the server recorded with status ERROR. */
  errors: number;
  /** LLM calls the dashboard made and priced (BILLED_LLM_CALLS): the denominator of tokens per call. */
  llmCalls: number;
  /** Cost of those calls only. */
  totalCostUsd: number;
  /** Model tokens of those calls only; a skill load's file size is not a token count. */
  totalTokens: number;
  /** Seconds, summed over the events that recorded a duration. */
  totalDurationSec: number;
  /** True when the skill has a billed LLM call, so the cost column applies. */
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

/**
 * The name the skill table and Most Used Skills show for a stored skill name, or null
 * for a row that is no skill's work. One rule, so a skill is one bar and one row.
 */
export function skillDisplayName(stored: string | null): string | null {
  const raw = stored ?? NO_SKILL;
  const name = tableName(raw);
  return isSkillTrace(raw, name) ? null : name;
}

const known = (value: string | null): value is string => Boolean(value) && value !== 'unknown';

export async function getSkillTable(filter: AggregateFilter): Promise<SkillRow[]> {
  const where = buildAnalyticsWhere(filter);
  const [sums, errors, fallbacks] = await Promise.all([
    prisma.analyticsEvent.groupBy({
      by: ['skillName', 'kind', 'origin', 'model', 'agent'],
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
      where: { AND: [where, BILLED_LLM_CALLS, { metadata: { path: ['pricingFallback'], equals: true } }] },
      _count: { _all: true },
    }),
  ]);

  const rows = new Map<string, SkillRow & { modelSet: Set<string>; agentSet: Set<string> }>();
  for (const g of sums) {
    const name = skillDisplayName(g.skillName);
    if (name === null) continue;
    const row = rows.get(name) ?? {
      name, events: 0, errors: 0, llmCalls: 0, totalCostUsd: 0, totalTokens: 0, totalDurationSec: 0,
      isLlmSkill: false, hasPricingFallback: false, models: [], agents: [],
      modelSet: new Set<string>(), agentSet: new Set<string>(),
    };
    rows.set(name, row);
    row.events += g._count._all;
    row.totalDurationSec += g._sum.duration ?? 0;
    if (g.kind === 'llm_generation') {
      if (known(g.model)) row.modelSet.add(g.model);
      // Only calls the dashboard priced count as cost and tokens; see BILLED_LLM_CALLS.
      if (g.origin === BILLED_ORIGIN) {
        row.isLlmSkill = true;
        row.llmCalls += g._count._all;
        row.totalCostUsd += g._sum.totalCost ?? 0;
        row.totalTokens += g._sum.totalTokens ?? 0;
      }
    }
    if (known(g.agent)) row.agentSet.add(g.agent);
  }
  for (const g of errors) {
    const row = rows.get(skillDisplayName(g.skillName) ?? '');
    if (row) row.errors += g._count._all;
  }
  for (const g of fallbacks) {
    const row = rows.get(skillDisplayName(g.skillName) ?? '');
    if (row) row.hasPricingFallback = true;
  }

  return [...rows.values()]
    .map(({ modelSet, agentSet, ...row }) => ({
      ...row,
      models: [...modelSet].sort(),
      agents: [...agentSet].sort(),
    }))
    .sort((a, b) => b.events - a.events);
}
