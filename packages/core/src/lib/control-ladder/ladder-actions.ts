import {
  type Ladder,
  type Rung,
  type RungStatus,
} from './control-ladder-schema';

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
