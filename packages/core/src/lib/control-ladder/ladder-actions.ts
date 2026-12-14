import {
  type Ladder,
  type Rung,
  type RungStatus,
} from './control-ladder-schema';
import { checkLadderChange } from './ladder-change';
import { readLadderFile, writeLadderFile } from './ladder-file';

/** The rung `id`, which must currently have one of the `from` statuses. */
function rungToChange({
  ladder,
  id,
  from,
}: {
  ladder: Ladder;
  id: string;
  from: RungStatus[];
}): Rung {
  const rung = ladder.rungs.find((r) => r.id === id);
  if (!rung) throw new Error(`no rung ${id} in the ladder`);
  if (!from.includes(rung.status)) {
    throw new Error(
      `rung ${id} is ${rung.status}; only ${from.join(' or ')} can change`
    );
  }
  return rung;
}

const replace = (ladder: Ladder, changed: Rung): Ladder => ({
  ...ladder,
  rungs: ladder.rungs.map((r) => (r.id === changed.id ? changed : r)),
});

/** proposed → active, recording who approved it and when. Returns a new ladder. */
export function activateRung({
  ladder,
  id,
  approvedBy,
  today,
}: {
  ladder: Ladder;
  id: string;
  approvedBy: string;
  today: string;
}): Ladder {
  const rung = rungToChange({ ladder, id, from: ['proposed'] });
  return replace(ladder, {
    ...rung,
    status: 'active',
    approvedBy,
    approvedAt: today,
  });
}

/** proposed or active → retired; the id stays, so the ladder never shrinks. */
export function retireRung({
  ladder,
  id,
  retiredBy,
  today,
  reason,
}: {
  ladder: Ladder;
  id: string;
  retiredBy: string;
  today: string;
  reason: string;
}): Ladder {
  if (!reason.trim()) throw new Error('a reason is required to retire a rung');
  const rung = rungToChange({ ladder, id, from: ['proposed', 'active'] });
  return replace(ladder, {
    ...rung,
    status: 'retired',
    retiredBy,
    retiredAt: today,
    reason: reason.trim(),
  });
}

/** Activation and retirement run only in a terminal the owner opened. */
export function assertInteractive({
  stdinIsTTY,
  stdoutIsTTY,
}: {
  stdinIsTTY: boolean;
  stdoutIsTTY: boolean;
}): void {
  if (!stdinIsTTY || !stdoutIsTTY) {
    throw new Error(
      "needs a terminal you opened yourself (an agent's shell has none)"
    );
  }
}

/** The CLI exit code for a failed action: a system read or write failure (it
 * has a numeric `errno`) is an environment error, 2; anything else, such as a
 * refused rule, a schema failure or a closed prompt, is 1. */
export function actionExitCode(error: unknown): 1 | 2 {
  return typeof (error as { errno?: unknown } | null)?.errno === 'number'
    ? 2
    : 1;
}

/**
 * Applies `action` to the rung `id` in `file` after the owner types the id back.
 * The change is computed (and refused) before asking; any other answer writes
 * nothing. Returns whether the file was written.
 */
export async function runLadderAction({
  file,
  action,
  id,
  reason,
  actor,
  today,
  ask,
}: {
  file: string;
  action: 'activate' | 'retire';
  id: string;
  reason?: string;
  actor: string;
  today: string;
  ask: (question: string) => Promise<string>;
}): Promise<boolean> {
  const before = await readLadderFile(file);
  const common = { ladder: before, id, today };
  const after =
    action === 'activate'
      ? activateRung({ ...common, approvedBy: actor })
      : retireRung({ ...common, retiredBy: actor, reason: reason ?? '' });
  const shown = before.rungs.find((r) => r.id === id);
  console.log(JSON.stringify(shown, null, 2));
  if ((await ask(`Type ${id} to ${action}: `)) !== id) return false;
  const problems = checkLadderChange({ baseline: before, current: after });
  if (problems.length > 0) throw new Error(problems.join('\n'));
  await writeLadderFile(file, after);
  return true;
}
