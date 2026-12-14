/** Byte caps for the JSON that `summary` and `show` hand to a model (LR4): a
 * cap of N bytes is at most N tokens on any tokenizer. Array tails are dropped
 * in a fixed order and every drop is recorded in `truncated`. */

/** The fixed fields alone exceed the cap; the CLI exits 41. */
export class CapExceeded extends Error {}

export type Truncation = { field: string; kept: number; dropped: number };

/** Compact JSON of `value` plus `truncated`, at most `maxBytes` UTF-8 bytes. */
export function capJson({
  value,
  maxBytes,
  dropOrder,
}: {
  value: Record<string, unknown>;
  maxBytes: number;
  dropOrder: readonly string[];
}): string {
  const fields = { ...value };
  const truncated: Truncation[] = [];
  const text = () => JSON.stringify({ ...fields, truncated });
  for (const field of dropOrder) {
    const all = value[field];
    if (!Array.isArray(all))
      throw new Error(`capJson: ${field} is not an array`);
    const entry = { field, kept: all.length, dropped: 0 };
    while (Buffer.byteLength(text()) > maxBytes && entry.kept > 0) {
      if (entry.dropped === 0) truncated.push(entry);
      entry.kept -= 1;
      entry.dropped += 1;
      fields[field] = all.slice(0, entry.kept);
    }
  }
  const result = text();
  const size = Buffer.byteLength(result);
  if (size > maxBytes)
    throw new CapExceeded(
      `output needs ${size} bytes with every droppable list empty; the cap is ${maxBytes}`
    );
  return result;
}
