'use client';

import { Select } from '@/components/ui/select';
import type { UsageFilter } from '@/legacy/lib/usage-filter';
import { X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** The values come from the server (props), so this client file never imports server code. */
export type UsageFilterOptions = Record<'actor' | 'origin' | 'startedBy' | 'domain', readonly string[]>;

const SELECTS = [
  { key: 'actor', label: 'Run by' },
  { key: 'origin', label: 'Came from' },
  { key: 'startedBy', label: 'Started by' },
  { key: 'domain', label: 'Domain' },
] as const;

/** How the dashboard names a stamped value; every usage component uses these. */
export const VALUE_LABELS: Record<string, string> = {
  human: 'A person',
  agent: 'An agent',
  unknown: 'Not recorded',
  web: 'This dashboard',
  mcp: 'An editor (MCP)',
  user: 'You (slash command)',
  unverified: 'Unverified claim',
};

/** Drill-down filters kept in the URL, so a filtered view can be shared and reloaded. */
export function UsageFilterBar({ options, values }: { options: UsageFilterOptions; values: UsageFilter }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`${pathname}?${params.toString()}`);
  };

  return (
    <section aria-label="Usage filters" className="flex flex-wrap items-end gap-3">
      {SELECTS.map(({ key, label }) => (
        <label key={key} className="flex min-w-[150px] flex-col gap-1">
          <span className="ml-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
          <Select
            value={values[key] ?? ''}
            onChange={(value) => setParam(key, value)}
            placeholder="Any"
            options={options[key].map((value) => ({ value, label: VALUE_LABELS[value] ?? value }))}
          />
        </label>
      ))}
      {values.skill && (
        <button
          type="button"
          onClick={() => setParam('skill', '')}
          aria-label={`Clear the skill filter: ${values.skill}`}
          className="flex h-9 items-center gap-1 rounded-md border border-border/60 px-3 text-sm"
        >
          Skill: {values.skill}
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
