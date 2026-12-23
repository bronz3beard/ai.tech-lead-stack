import type { Prisma } from '@prisma/client';
import { SKILL_DOMAINS } from '@zenithfoundry/tech-lead-stack/skills/skill-domain';
import { normalizeSkillName } from '@zenithfoundry/tech-lead-stack/trace-utils';
import { z } from 'zod';
import { ACTORS, actorWhere } from './actor';
import { INVOKED_BY } from './event-ingest';

/** Where a row came from: a dashboard route ('web') or an agent token ('mcp'). Stamped by the server. */
export const ORIGINS = ['web', 'mcp'] as const;

/**
 * Drill-down filters on the usage views. Every field selects on a column the
 * server stamps, never on metadata a sender wrote. URL parameters are untrusted.
 */
const FIELDS = {
  actor: z.enum(ACTORS),
  origin: z.enum(ORIGINS),
  startedBy: z.enum(INVOKED_BY),
  domain: z.string().refine((d) => SKILL_DOMAINS.includes(d)),
  skill: z.string().trim().min(1).max(200).transform(normalizeSkillName),
};

/** What each select in the filter bar offers. */
export const USAGE_FILTER_OPTIONS = { actor: ACTORS, origin: ORIGINS, startedBy: INVOKED_BY, domain: SKILL_DOMAINS };

export type UsageFilter ={ [K in keyof typeof FIELDS]?: z.output<(typeof FIELDS)[K]> };
export const USAGE_FILTER_KEYS = Object.keys(FIELDS) as (keyof UsageFilter)[];

/** Keeps each valid value and drops each invalid one, so one bad parameter does not clear the rest. */
export function parseUsageFilter(params: Record<string, string | string[] | undefined> = {}): UsageFilter {
  const filter: Record<string, unknown> = {};
  for (const key of USAGE_FILTER_KEYS) {
    const parsed = FIELDS[key].safeParse(params[key]);
    if (parsed.success) filter[key] = parsed.data;
  }
  return filter as UsageFilter;
}

/** One condition per filter, AND-ed by buildAnalyticsWhere after the access scope. */
export function usageFilterWhere(filter: UsageFilter): Prisma.AnalyticsEventWhereInput[] {
  return [
    ...(filter.actor ? [actorWhere(filter.actor)] : []),
    ...(filter.origin ? [{ origin: filter.origin }] : []),
    ...(filter.startedBy ? [{ invokedBy: filter.startedBy }] : []),
    ...(filter.domain ? [{ domain: filter.domain }] : []),
    ...(filter.skill ? [{ skillName: filter.skill }] : []),
  ];
}
