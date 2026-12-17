import type { InvokedBy } from './event-ingest';

/**
 * Who started each skill run, from the server-stamped `invokedBy`: `user` (a person
 * picked the slash command, or used the web app), `agent` (the model called the
 * tool), `unverified` (a command file says a person did; nothing can check it).
 * `unknown`: a stamped row from before the server recorded who started it.
 */
export type StarterSplit = Record<InvokedBy | 'unknown', number>;

const KNOWN: readonly string[] = ['user', 'agent', 'unverified'] satisfies InvokedBy[];

export function splitStarters(groups: { invokedBy: string | null; count: number }[]): StarterSplit {
  const split: StarterSplit = { user: 0, agent: 0, unverified: 0, unknown: 0 };
  for (const { invokedBy, count } of groups) {
    split[invokedBy !== null && KNOWN.includes(invokedBy) ? (invokedBy as InvokedBy) : 'unknown'] += count;
  }
  return split;
}

/**
 * Started by a person ÷ (person + agent). Unverified runs are never counted as a
 * person's, and runs with no record are left out; starterNote names both. Null when none is known.
 */
export function personShare(split: StarterSplit): number | null {
  const known = split.user + split.agent;
  return known > 0 ? split.user / known : null;
}

/** Appended to the share's caption, so the runs left out of it are never hidden. */
export function starterNote(split: StarterSplit): string {
  const parts = [
    split.unverified > 0 ? `${split.unverified.toLocaleString()} unverified` : '',
    split.unknown > 0 ? `${split.unknown.toLocaleString()} with no record of who started them` : '',
  ].filter(Boolean);
  return parts.length > 0 ? `; ${parts.join(' and ')} left out` : '';
}
