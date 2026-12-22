/**
 * @file simulate.mjs
 * @description Throughput simulation for delivery-forecast: how many weeks a
 * scope takes when each coming week looks like one drawn from the past weeks.
 * Weeks in which nothing finished are kept. The random numbers come from a
 * seeded generator, so the same inputs always give the same answer.
 * Pure functions; nothing is read or written here.
 */

/** FNV-1a, 32 bit: a small, well-known hash. Returns an unsigned integer. */
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text))
    hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

/** mulberry32 (Tommy Ettinger): a function that returns numbers in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sorted = (value) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, sorted(value[key])])
      )
    : value;

/** The seed for a set of inputs: the same inputs in any key order, same seed. */
export const seedOf = (inputs) =>
  fnv1a(JSON.stringify(inputs, (_key, value) => sorted(value)));
