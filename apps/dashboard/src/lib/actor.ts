import type { Prisma } from '@prisma/client';

/**
 * Who ran the work, from the server-stamped `actorType`: dashboard routes write
 * `HUMAN` (a person in a browser session), agent tokens and reflexion loops
 * `AGENT`. Every view classifies rows with this one function, so a table, a
 * tile and the public page can never count the same row differently.
 */
export const ACTORS = ['human', 'agent', 'unknown'] as const;
export type Actor = (typeof ACTORS)[number];
export type ActorSplit = Record<Actor, number>;

const STORED = { human: 'HUMAN', agent: 'AGENT' } as const;

/** A missing or unrecognised value is unknown: never guessed from metadata, never counted as human. */
export function classifyActor(actorType: string | null | undefined): Actor {
  if (actorType === STORED.human) return 'human';
  if (actorType === STORED.agent) return 'agent';
  return 'unknown';
}

/** The database condition for the rows classifyActor puts in `actor`. */
export function actorWhere(actor: Actor): Prisma.AnalyticsEventWhereInput {
  if (actor !== 'unknown') return { actorType: STORED[actor] };
  return { OR: [{ actorType: null }, { actorType: { notIn: Object.values(STORED) } }] };
}

export function splitActors(groups: { actorType: string | null | undefined; count: number }[]): ActorSplit {
  const split: ActorSplit = { human: 0, agent: 0, unknown: 0 };
  for (const group of groups) split[classifyActor(group.actorType)] += group.count;
  return split;
}

/** Agent ÷ (human + agent); rows with an unknown actor are left out. Null when none is known. */
export function agentShare(split: ActorSplit): number | null {
  const known = split.human + split.agent;
  return known > 0 ? split.agent / known : null;
}

/** Appended to a share's caption, so rows left out of it are never hidden. */
export function unknownActorNote(unknown: number): string {
  return unknown > 0 ? `; ${unknown.toLocaleString()} with no recorded actor left out` : '';
}
