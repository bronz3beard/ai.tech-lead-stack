import { Lightbulb, Plus } from 'lucide-react';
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
  /** Called with a session id, or null to start a new inquiry. */
  onSelect: (id: string | null) => void;
}

export default function AristotleSidebar({
  sessions,
  activeSessionId,
  metrics,
  loadError,
  onSelect,
}: AristotleSidebarProps) {
  return (
    <aside className="hidden md:flex w-72 shrink-0 flex-col bg-zinc-950">
      <div className="p-4 space-y-3 border-b border-zinc-800">
        <div className="flex items-center gap-2 font-semibold">
          <Lightbulb className="h-4 w-4 text-indigo-400" aria-hidden />
          Aristotle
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
          <button
            key={session.id}
            type="button"
            aria-current={session.id === activeSessionId ? 'true' : undefined}
            onClick={() => onSelect(session.id)}
            className={`w-full text-left truncate p-2 rounded-md text-sm transition-colors ${
              session.id === activeSessionId
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
            }`}
          >
            {session.title}
          </button>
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
          </dl>
        </section>
      )}
    </aside>
  );
}
