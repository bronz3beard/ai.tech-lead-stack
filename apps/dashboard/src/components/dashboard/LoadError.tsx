import { AlertTriangle } from 'lucide-react';

/** Stands in for a card whose query failed, so a failure never reads as zero. */
export function LoadError({ error }: { error: string }) {
  return (
    <div role="alert" className="flex gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
      <p>
        {error} No numbers are shown for it, so nothing here reads as zero. The server log has the details.
      </p>
    </div>
  );
}
