'use client';

import { UNVERIFIED_EDITORS } from '@/legacy/lib/unverified-editors';
import { Info } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

const DOCS_URL =
  'https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/web-app.md#usage-events-sent-by-agents';

/** Explains `unverified` runs where they appear, so they are never read as yours or the agent's. */
export function UnverifiedEditorsBanner({ count }: { count: number }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (count === 0) return null;

  const params = new URLSearchParams(searchParams.toString());
  params.set('startedBy', 'unverified');

  return (
    <aside role="note" className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
      <div className="space-y-2">
        <p>
          {count.toLocaleString()} runs here are marked unverified: a command file said you started them, and
          nothing can check that. These editors cannot prove you picked the command, so their runs never count
          as yours:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          {UNVERIFIED_EDITORS.map(({ editor, why }) => (
            <li key={editor}>
              <strong>{editor}</strong>: {why}
            </li>
          ))}
        </ul>
        <p>
          <Link href={`${pathname}?${params.toString()}`} className="font-medium underline">
            Show the unverified runs
          </Link>{' '}
          ·{' '}
          <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className="underline">
            How runs are attributed
          </a>
        </p>
      </div>
    </aside>
  );
}
