import { Info } from 'lucide-react';

/**
 * Says how many rows in view no card counts: rows a client wrote straight to the
 * database, so the server never checked who sent them, for which project, or who ran them.
 */
export function UnstampedRowsNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <aside role="note" className="flex gap-3 rounded-xl border border-border/60 bg-card/40 px-4 py-3 text-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p>
        Not counted: {count.toLocaleString()} older {count === 1 ? 'event' : 'events'} in this view that a client
        wrote straight to the database. The server never checked their sender, project or actor, so no number on
        this page includes them.
      </p>
    </aside>
  );
}
