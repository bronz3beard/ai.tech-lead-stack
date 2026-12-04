'use client';

import type { AristotleMetricsReport } from '@/lib/aristotle/metrics-loader';
import type { Outcome } from '@/lib/aristotle/session-metrics';
import { Menu } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import AristotleChat from './AristotleChat';
import AristotleSidebar from './AristotleSidebar';

export interface SessionSummary {
  id: string;
  title: string;
  outcome: Outcome | null;
  updatedAt: string;
}

/** What GET /api/skills/aristotle/metrics returns. */
export type MetricsResponse = AristotleMetricsReport;

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  return (await res.json()) as T;
}

export default function AristotleClient() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  /**
   * Changes only when the user picks a session or starts a new one. The chat
   * must not re-mount when the server assigns an id mid-stream, or the live
   * stream would be dropped.
   */
  const [mountKey, setMountKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The session list is a drawer below the `md` width; always shown above it.
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Aborting on cleanup means an older, slower response can never overwrite a
  // newer one when refreshes overlap.
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchJson<{ sessions: SessionSummary[] }>(
        '/api/skills/aristotle/sessions',
        controller.signal
      ),
      fetchJson<MetricsResponse>(
        '/api/skills/aristotle/metrics',
        controller.signal
      ),
    ])
      .then(([list, summary]) => {
        setSessions(list.sessions);
        setMetrics(summary);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        console.error('[aristotle] Failed to load sessions:', err);
        setLoadError('Could not load your sessions.');
      });
    return () => controller.abort();
  }, [refreshKey]);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  const selectSession = useCallback((id: string | null) => {
    setSessionId(id);
    setMountKey((key) => key + 1);
    setIsDrawerOpen(false);
  }, []);

  // One delete at a time: `deletingId` disables every delete button until the
  // request settles, so the same session cannot be deleted twice.
  const deleteSession = useCallback(
    async (id: string) => {
      setDeletingId(id);
      try {
        const res = await fetch(
          `/api/skills/aristotle/sessions?sessionId=${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        );
        if (!res.ok) throw new Error(`Delete responded ${res.status}`);
        if (id === sessionId) selectSession(null);
        refresh();
      } catch (err) {
        console.error('[aristotle] Failed to delete session:', err);
        setLoadError('Could not delete that inquiry. Try again.');
      } finally {
        setDeletingId(null);
      }
    },
    [sessionId, selectSession, refresh]
  );

  const outcome =
    sessions.find((session) => session.id === sessionId)?.outcome ?? null;

  return (
    <div className="relative flex h-full bg-zinc-950 text-zinc-100 overflow-hidden">
      {isDrawerOpen && (
        <button
          type="button"
          aria-label="Close inquiries"
          tabIndex={-1}
          onClick={() => setIsDrawerOpen(false)}
          className="md:hidden absolute inset-0 z-30 bg-black/60"
        />
      )}
      <AristotleSidebar
        sessions={sessions}
        activeSessionId={sessionId}
        metrics={metrics}
        loadError={loadError}
        isOpen={isDrawerOpen}
        deletingId={deletingId}
        onSelect={selectSession}
        onDelete={deleteSession}
        onClose={() => setIsDrawerOpen(false)}
      />
      <main className="flex-1 flex flex-col min-w-0 border-l border-zinc-800">
        <div className="md:hidden flex items-center border-b border-zinc-800 px-2 py-1.5">
          <button
            type="button"
            aria-expanded={isDrawerOpen}
            aria-controls="aristotle-inquiries"
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-zinc-300 hover:bg-zinc-800"
          >
            <Menu className="h-4 w-4" aria-hidden />
            Inquiries
          </button>
        </div>
        <AristotleChat
          key={mountKey}
          sessionId={sessionId}
          outcome={outcome}
          onSessionAssigned={setSessionId}
          onChanged={refresh}
        />
      </main>
    </div>
  );
}
