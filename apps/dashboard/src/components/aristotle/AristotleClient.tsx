'use client';

import type { AristotleMetrics, Outcome } from '@/lib/aristotle/session-metrics';
import { useCallback, useEffect, useState } from 'react';
import AristotleChat from './AristotleChat';
import AristotleSidebar from './AristotleSidebar';

export interface SessionSummary {
  id: string;
  title: string;
  outcome: Outcome | null;
  updatedAt: string;
}

export interface MetricsResponse {
  scope: 'own' | 'all-users';
  capped: boolean;
  metrics: AristotleMetrics;
}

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
  }, []);

  const outcome =
    sessions.find((session) => session.id === sessionId)?.outcome ?? null;

  return (
    <div className="flex h-full bg-zinc-950 text-zinc-100 overflow-hidden">
      <AristotleSidebar
        sessions={sessions}
        activeSessionId={sessionId}
        metrics={metrics}
        loadError={loadError}
        onSelect={selectSession}
      />
      <main className="flex-1 flex flex-col min-w-0 border-l border-zinc-800">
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
