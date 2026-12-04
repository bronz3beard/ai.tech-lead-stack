'use client';

import ChatMessageList from '@/components/chat/ChatMessageList';
import { OUTCOMES, type Outcome } from '@/lib/aristotle/session-metrics';
import { useChat, type UIMessage } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { Send } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const OUTCOME_LABELS: Record<Outcome, string> = {
  discovered: 'I worked it out',
  told: 'I needed the answer',
  unresolved: 'Not solved',
};

const STARTERS = [
  'Help me think through why my search results sometimes show stale data.',
  "I'm trying to figure out how to structure state for a multi-step form.",
  'Teach me why my SQL query gets slower as the table grows.',
];

/** Custom data events from the chat route arrive bare or in a `data` envelope. */
function eventPayload(event: unknown): Record<string, unknown> {
  if (typeof event !== 'object' || event === null) return {};
  const inner = 'data' in event ? event.data : event;
  return typeof inner === 'object' && inner !== null
    ? (inner as Record<string, unknown>)
    : {};
}

export interface AristotleChatProps {
  /** Session to resume, or null for a new inquiry. */
  sessionId: string | null;
  /** The user's saved verdict on this session, if any. */
  outcome: Outcome | null;
  /** Called once when the server creates a session for a new inquiry. */
  onSessionAssigned: (id: string) => void;
  /** Called when the session list or the metrics may have changed. */
  onChanged: () => void;
}

export default function AristotleChat({
  sessionId,
  outcome,
  onSessionAssigned,
  onChanged,
}: AristotleChatProps) {
  const [input, setInput] = useState('');
  // A failure reported by the route inside an otherwise successful stream.
  const [replyError, setReplyError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isRating, setIsRating] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  // This component is re-mounted per session, so the initial id tells whether
  // the server still has to assign one.
  const sessionAssigned = useRef(sessionId !== null);
  const initialSessionId = useRef(sessionId);

  const transport = useMemo(
    () => new DefaultChatTransport({ api: '/api/skills/aristotle/chat' }),
    []
  );

  const { messages, status, sendMessage, error, setMessages } = useChat({
    transport,
    onData: (event: unknown) => {
      const payload = eventPayload(event);

      if (typeof payload.error === 'string') setReplyError(payload.error);
      if (typeof payload.sessionId === 'string' && !sessionAssigned.current) {
        sessionAssigned.current = true;
        onSessionAssigned(payload.sessionId);
        onChanged();
      }
      if (payload.status === 'DONE') onChanged();
    },
    onError: (err: Error) => console.error('[aristotle] Chat error:', err),
  });

  // Load the stored conversation when resuming. The abort keeps a slow
  // response for a session the user already left from being applied.
  useEffect(() => {
    const id = initialSessionId.current;
    if (!id) return;

    const controller = new AbortController();
    fetch(`/api/skills/aristotle/sessions?sessionId=${encodeURIComponent(id)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`History responded ${res.status}`);
        const data = (await res.json()) as { messages: UIMessage[] };
        setMessages(data.messages);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        console.error('[aristotle] Failed to load history:', err);
        setHistoryError('Could not load this conversation.');
      });
    return () => controller.abort();
  }, [setMessages]);

  // 'submitted' covers the wait before the first token, so a second message
  // cannot be sent while a reply is still on its way.
  const isBusy = status === 'submitted' || status === 'streaming';

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    setReplyError(null);
    sendMessage(
      { parts: [{ type: 'text', text: trimmed }] },
      { body: { sessionId } }
    );
    setInput('');
  };

  const rate = async (verdict: Outcome) => {
    if (!sessionId || isRating) return;
    setIsRating(true);
    setRatingError(null);
    try {
      const res = await fetch('/api/skills/aristotle/sessions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, outcome: verdict }),
      });
      if (!res.ok) throw new Error(`Rating responded ${res.status}`);
      onChanged();
    } catch (err) {
      console.error('[aristotle] Failed to save verdict:', err);
      setRatingError('Could not save that. Try again.');
    } finally {
      setIsRating(false);
    }
  };

  const hasReply = messages.some((message) => message.role === 'assistant');

  return (
    <>
      <div className="flex-1 overflow-y-auto p-4 md:p-8">
        {messages.length === 0 && !isBusy ? (
          <section className="max-w-2xl mx-auto mt-12 space-y-6">
            <div className="space-y-2">
              <h1 className="text-2xl font-bold">Aristotle</h1>
              <p className="text-sm text-zinc-500">
                The Aristotle <dfn>Maieutic</dfn> Engine. Maieutic is said
                &quot;may-YOO-tik&quot;: the Socratic art of drawing an answer
                out of someone with questions.
              </p>
              <p className="text-zinc-400">
                A thinking partner that asks before it answers. Describe what
                you are trying to work out and it will help you get there
                yourself. Say &quot;just tell me&quot; at any point to get the
                direct answer.
              </p>
              <p className="text-sm text-zinc-500">
                It cannot see your code or change anything. Paste what it
                should look at.
              </p>
            </div>
            {historyError ? (
              <p role="alert" className="text-sm text-red-400">
                {historyError}
              </p>
            ) : (
              <ul className="space-y-2">
                {STARTERS.map((starter) => (
                  <li key={starter}>
                    <button
                      type="button"
                      onClick={() => send(starter)}
                      className="w-full text-left text-sm px-4 py-3 rounded-lg border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-indigo-500/60 hover:text-white transition-colors"
                    >
                      {starter}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <ChatMessageList messages={messages} isLoading={isBusy} />
        )}
        {(replyError || error) && (
          <div
            role="alert"
            className="max-w-4xl mx-auto p-4 mt-4 bg-red-900/20 border border-red-500/50 rounded-lg text-red-400"
          >
            {replyError || error?.message || 'An error occurred.'}
          </div>
        )}
      </div>

      {sessionId && hasReply && !isBusy && (
        <div className="px-4 md:px-6 py-3 border-t border-zinc-800 bg-zinc-950">
          <div
            role="group"
            aria-labelledby="aristotle-verdict-label"
            className="max-w-4xl mx-auto flex flex-wrap items-center gap-2"
          >
            <span
              id="aristotle-verdict-label"
              className="mr-2 text-xs text-zinc-500"
            >
              How did this go?
            </span>
            {OUTCOMES.map((verdict) => (
              <button
                key={verdict}
                type="button"
                aria-pressed={outcome === verdict}
                disabled={isRating}
                onClick={() => rate(verdict)}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors disabled:opacity-50 ${
                  outcome === verdict
                    ? 'border-indigo-500 bg-indigo-500/20 text-white'
                    : 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
                }`}
              >
                {OUTCOME_LABELS[verdict]}
              </button>
            ))}
            {ratingError && (
              <span role="alert" className="text-xs text-red-400">
                {ratingError}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="p-4 md:p-6 border-t border-zinc-800 bg-zinc-950/80 backdrop-blur-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="relative max-w-4xl mx-auto flex items-end"
        >
          <label htmlFor="aristotle-input" className="sr-only">
            Message Aristotle
          </label>
          <textarea
            id="aristotle-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="What are you trying to work out?"
            rows={2}
            className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl py-3 pl-4 pr-12 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 resize-none max-h-50 text-zinc-100 placeholder-zinc-500"
          />
          <button
            type="submit"
            aria-label="Send message"
            disabled={isBusy || !input.trim()}
            className="absolute right-2 bottom-2 p-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-zinc-800 disabled:text-zinc-500 text-white rounded-xl transition-colors"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
        <p className="text-center mt-2 text-[10px] text-zinc-500">
          Advisory only. AI can make mistakes; references are unverified until
          you check them.
        </p>
      </div>
    </>
  );
}
