// Hard byte cap for retro digest output (retro plan §1.1, LR4).
// Fixed drop order when over the cap: oldest gates, lane slices, unplanned files, lowest-priority candidates.
const DROPS = [
  ['gates', (d) => d.gates?.shift()],
  ['lanes.slices', (d) => d.lanes?.find((l) => l.slices?.length)?.slices.pop()],
  ['plannedVsActual.unplanned', (d) => d.plannedVsActual?.unplanned?.pop()],
  ['candidates', (d) => d.candidates?.pop()],
];

/**
 * The output line (JSON + newline) of `value` within `maxBytes` UTF-8 bytes (tokens ≤ bytes on any
 * tokenizer), or throws. `refresh` re-derives summary fields after each drop, so none goes stale.
 */
export function capBytes({ value: d, maxBytes, refresh = () => {} }) {
  const dropped = {};
  for (;;) {
    refresh(d);
    d.truncated = Object.entries(dropped).map(([field, n]) => ({ field, dropped: n }));
    let text = '';
    for (let bytes = 0, i = 0; i < 4; i += 1) {
      d.bytes = bytes;
      text = `${JSON.stringify(d)}\n`;
      if (Buffer.byteLength(text) === bytes) break;
      bytes = Buffer.byteLength(text);
    }
    if (Buffer.byteLength(text) <= maxBytes) return text;
    const drop = DROPS.find(([, fn]) => fn(d) !== undefined);
    if (!drop) throw new Error(`digest exceeds hard cap of ${maxBytes} bytes`);
    dropped[drop[0]] = (dropped[drop[0]] ?? 0) + 1;
  }
}
