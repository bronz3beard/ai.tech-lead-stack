/**
 * @file simulate.mjs
 * @description Throughput simulation for delivery-forecast: how many weeks a
 * scope takes when each coming week looks like one drawn from the past weeks.
 * Weeks in which nothing finished are kept. The random numbers come from a
 * seeded generator, so the same inputs always give the same answer.
 * Pure functions; nothing is read or written here.
 */

export const TRIALS = 10000;
// Our choice: under this many whole weeks the history is too thin to simulate.
export const MIN_WEEKS_TO_SIMULATE = 10;
// Our choice: ten years. A trial stops one week past it, so a result above
// MAX_WEEKS means "later than MAX_WEEKS weeks", not a number of weeks.
export const MAX_WEEKS = 520;
const UINT32 = 0xffffffff;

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

const whole = (n, min = 0) => Number.isInteger(n) && n >= min;

/** True for a list of whole numbers, 0 or more: finished items per week. */
export const isCounts = (value) =>
  Array.isArray(value) && value.every((n) => whole(n));

/** Throws unless `seed` is a whole number that fits 32 bits. */
export function checkSeed(seed) {
  if (!whole(seed) || seed > UINT32)
    throw new Error(`seed must be a whole number from 0 to ${UINT32}`);
}

/**
 * The smallest value of `ascending` at or below which at least `p` of the
 * values fall (nearest rank). It is always one of the values.
 */
export const rank = (ascending, p) =>
  ascending[Math.max(0, Math.ceil(p * ascending.length) - 1)];

const summary = (weeks) => {
  const ascending = [...weeks].sort((a, b) => a - b);
  return {
    p50: rank(ascending, 0.5),
    p85: rank(ascending, 0.85),
    p95: rank(ascending, 0.95),
  };
};

/**
 * Weeks until each feature, and the whole set, is done. `scopes` is one
 * `{ low, high }` item count per feature, in roadmap order: the team is taken
 * to finish them in that order. Each trial draws every scope, then draws past
 * weeks with replacement until all of it is done, or MAX_WEEKS is passed.
 */
export function simulate({ weekly, scopes, trials = TRIALS, seed }) {
  if (!isCounts(weekly) || !weekly.some(Boolean))
    throw new Error(
      'weekly counts must be whole numbers, 0 or more, with one above 0'
    );
  if (!Array.isArray(scopes) || !scopes.length)
    throw new Error('give at least one scope');
  scopes.forEach(({ low, high }, i) => {
    if (!whole(low) || !whole(high) || low > high)
      throw new Error(
        `scope ${i + 1} must be whole numbers with 0 <= low <= high`
      );
  });
  if (!whole(trials, 1))
    throw new Error('trials must be a whole number above 0');
  const used = seed ?? seedOf({ weekly, scopes, trials });
  checkSeed(used);
  const random = mulberry32(used);
  const pick = (n) => Math.floor(random() * n);
  const perFeature = scopes.map(() => []);
  for (let trial = 0; trial < trials; trial++) {
    let target = 0;
    const targets = scopes.map(
      ({ low, high }) => (target += low + pick(high - low + 1))
    );
    let done = 0;
    let week = 0;
    targets.forEach((needed, i) => {
      while (done < needed && week <= MAX_WEEKS) {
        done += weekly[pick(weekly.length)];
        week += 1;
      }
      perFeature[i].push(week);
    });
  }
  const features = perFeature.map(summary);
  return { seed: used, trials, features, total: features.at(-1) };
}
