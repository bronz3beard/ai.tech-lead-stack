import {
  type Ladder,
  LADDER_REPO_PATH,
  type Rung,
  type RungStatus,
} from './control-ladder-schema';

/**
 * Change rules: the ladder at a baseline (the base branch, or the last commit)
 * against the current one. `baseline: null` (no file there) is a ladder with
 * zero rungs, never a reason to skip, so every rule runs on first creation.
 * Returns one message per broken rule; empty when the change is allowed.
 */
export function checkLadderChange({
  baseline,
  current,
}: {
  baseline: Ladder | null;
  current: Ladder;
}): string[] {
  const before = baseline?.rungs ?? [];
  const old = new Map<string, Rung>(before.map((r) => [r.id, r]));
  const currentIds = new Set(current.rungs.map((r) => r.id));
  const problems: string[] = [];

  // C1 no removal
  for (const id of old.keys()) {
    if (!currentIds.has(id)) {
      problems.push(`rung ${id} was removed; retire it instead`);
    }
  }
  // C2 no shrink
  if (current.rungs.length < before.length) {
    problems.push(
      `rung count fell from ${before.length} to ${current.rungs.length}`
    );
  }
  // C3 no rung becomes active except through proposed → active
  for (const rung of current.rungs) {
    const was = old.get(rung.id);
    if (!was && rung.status !== 'proposed') {
      problems.push(
        `new rung ${rung.id} must start as proposed, not ${rung.status}`
      );
    }
    if (was?.status === 'retired' && rung.status === 'active') {
      problems.push(`rung ${rung.id} cannot become active again once retired`);
    }
  }
  for (const rung of current.rungs) {
    const was = old.get(rung.id);
    if (!was) continue;
    // C4 provenance frozen: an AI rung can never be relabelled as human
    // (a retired rung's edits are reported once, by C6)
    for (const key of ['addedBy', 'source'] as const) {
      if (was.status !== 'retired' && rung[key] !== was[key]) {
        problems.push(`rung ${rung.id}: ${key} cannot change`);
      }
    }
    // C5 forward-only status (retired → active is reported by C3)
    if (rung.status === 'proposed' && was.status !== 'proposed') {
      problems.push(
        `rung ${rung.id} cannot go back from ${was.status} to proposed`
      );
    }
    // C6 an active rung only becomes retired; a retired rung never changes.
    // A status change already reported by C3 or C5 is not reported again.
    if (was.status === 'active' && rung.status !== 'proposed') {
      for (const key of FROZEN_WHEN_ACTIVE) {
        if (field(rung, key) !== field(was, key)) {
          problems.push(
            `active rung ${rung.id}: ${key} cannot change; retire it and propose a new id`
          );
        }
      }
    }
    if (
      rung.status === 'retired' &&
      was.status === 'retired' &&
      !sameFields(rung, was)
    ) {
      problems.push(`retired rung ${rung.id} cannot change`);
    }
  }
  return problems;
}

const FROZEN_WHEN_ACTIVE = [
  'order',
  'name',
  'deterministic',
  'kind',
  'approvedBy',
  'approvedAt',
] as const;

/** A rung field by name; undefined when this status has no such field. */
const field = (rung: Rung, key: string): unknown =>
  (rung as Record<string, unknown>)[key];

/** Same keys with the same values (every rung field is a primitive). */
function sameFields(a: Rung, b: Rung): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => field(a, key) === field(b, key));
}

/** A rung whose status differs from the baseline; new rungs are not changes. */
export type StatusChange = { rung: Rung; was: RungStatus };

export function statusChanges({
  baseline,
  current,
}: {
  baseline: Ladder | null;
  current: Ladder;
}): StatusChange[] {
  const old = new Map(baseline?.rungs.map((r) => [r.id, r.status]));
  return current.rungs.flatMap((rung) => {
    const was = old.get(rung.id);
    return was && was !== rung.status ? [{ rung, was }] : [];
  });
}

/**
 * C8: a status change is allowed only in a pull request whose author owns the
 * ladder file (owners from the base branch's CODEOWNERS, so a pull request
 * cannot add its own author). GitHub logins are case-insensitive. Proposing a
 * new rung needs no owner.
 */
export function checkTransitionAuthor({
  baseline,
  current,
  author,
  owners,
}: {
  baseline: Ladder | null;
  current: Ladder;
  author: string;
  owners: string[];
}): string[] {
  const login = author.toLowerCase();
  if (owners.some((owner) => owner.toLowerCase() === login)) return [];
  return statusChanges({ baseline, current }).map(
    ({ rung, was }) =>
      `rung ${rung.id} ${was}→${rung.status} needs a pull request by an owner of ${LADDER_REPO_PATH}; ${author} is not one`
  );
}
