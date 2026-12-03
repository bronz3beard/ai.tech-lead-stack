import { Lightbulb, Plus, Trash2, X } from 'lucide-react';
import type { MetricsResponse, SessionSummary } from './AristotleClient';

/** A rate with nothing behind it yet is shown as a dash, never as 0%. */
function percent(value: number | null): string {
  return value === null ? '–' : `${Math.round(value * 100)}%`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-mono text-zinc-200">{value}</dd>
    </div>
  );
}

interface AristotleSidebarProps {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  metrics: MetricsResponse | null;
  loadError: string | null;
  /** Below the `md` width the list is a drawer; this says whether it is open. */
  isOpen: boolean;
  /** The session being deleted, so its button cannot be pressed twice. */
  deletingId: string | null;
  /** Called with a session id, or null to start a new inquiry. */
  onSelect: (id: string | null) => void;
  /** Called after the user confirmed deleting a session. */
  onDelete: (id: string) => void;
  onClose: () => void;
}

export default function AristotleSidebar({
  sessions,
  activeSessionId,
  metrics,
  loadError,
  isOpen,
  deletingId,
  onSelect,
  onDelete,
  onClose,
}: AristotleSidebarProps) {
  const confirmDelete = (session: SessionSummary) => {
    const sure = window.confirm(
      `Delete "${session.title}" and all its messages? This cannot be undone.`
    );
    if (sure) onDelete(session.id);
  };

  return (
    <aside
      id="aristotle-inquiries"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      className={`${
        isOpen ? 'flex' : 'hidden'
      } md:flex absolute md:static inset-y-0 left-0 z-40 w-72 max-w-[85vw] shrink-0 flex-col bg-zinc-950 border-r border-zinc-800 md:border-r-0`}
    >
      <div className="p-4 space-y-3 border-b border-zinc-800">
        <div className="flex items-center justify-between gap-2 font-semibold">
          <span className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-indigo-400" aria-hidden />
            Aristotle
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inquiries"
            className="md:hidden p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onSelect(null)}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-sm font-medium transition-colors"
        >
          <Plus className="h-4 w-4" aria-hidden />
          New inquiry
        </button>
      </div>

      <nav
        aria-label="Your inquiries"
        className="flex-1 overflow-y-auto p-2 space-y-1"
      >
        {loadError && (
          <p role="alert" className="p-2 text-xs text-red-400">
            {loadError}
          </p>
        )}
        {!loadError && sessions.length === 0 && (
          <p className="p-2 text-xs text-zinc-500">No inquiries yet.</p>
        )}
        {sessions.map((session) => (
          <div
            key={session.id}
            className={`group flex items-center rounded-md transition-colors ${
              session.id === activeSessionId
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
            }`}
          >
            <button
              type="button"
              aria-current={session.id === activeSessionId ? 'true' : undefined}
              onClick={() => onSelect(session.id)}
              className="flex-1 min-w-0 text-left truncate p-2 text-sm"
            >
              {session.title}
            </button>
            <button
              type="button"
              aria-label={`Delete inquiry: ${session.title}`}
              disabled={deletingId !== null}
              onClick={() => confirmDelete(session)}
              className="shrink-0 p-2 text-zinc-500 hover:text-red-400 disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </nav>

      {metrics && (
        <section
          aria-labelledby="aristotle-health-heading"
          className="p-4 border-t border-zinc-800 text-xs space-y-2"
        >
          <h2
            id="aristotle-health-heading"
            className="font-semibold text-zinc-300"
          >
            Skill health
            <span className="ml-1 font-normal text-zinc-500">
              ({metrics.scope === 'all-users' ? 'all users' : 'your sessions'}
              {metrics.capped ? ', newest 1000' : ''})
            </span>
          </h2>
          <dl className="space-y-1">
            <Stat label="Sessions" value={String(metrics.metrics.sessions)} />
            <Stat label="Rated" value={String(metrics.metrics.ratedSessions)} />
            <Stat
              label="Got to an answer"
              value={percent(metrics.metrics.resolvedRate)}
            />
            <Stat
              label="Worked it out themselves"
              value={percent(metrics.metrics.discoveredRate)}
            />
            <Stat
              label="Replies that kept the rules"
              value={percent(metrics.metrics.compliantTurnRate)}
            />
            <Stat
              label="Asked for the answer"
              value={percent(metrics.metrics.directAnswerSessionRate)}
            />
            <Stat
              label="On a cloud model"
              value={String(metrics.byLocation.cloud.sessions)}
            />
            <Stat
              label="On a local model"
              value={String(metrics.byLocation.local.sessions)}
            />
          </dl>
        </section>
      )}
    </aside>
  );
}
