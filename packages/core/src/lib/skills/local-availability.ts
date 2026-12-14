import type { ModelClass } from './class-overrides.js';

const WEIGHT: Record<ModelClass, number> = { small: 1, mid: 2, large: 3 };

/**
 * True when a skill whose model-class floor is `floor` may run on a
 * `localClass` model. No local class or no floor hides nothing; an unknown
 * floor ranks lowest, so it is never hidden.
 */
export function fitsLocalClass(
  floor: string | undefined,
  localClass: ModelClass | undefined
): boolean {
  if (!localClass || !floor) return true;
  const needed = WEIGHT[floor.toLowerCase() as ModelClass] ?? 0;
  return needed <= WEIGHT[localClass];
}

/** True when a skill targets `local` and its floor fits this machine's class. */
export function isAvailableOnLocal(
  { targets, floor }: { targets?: string[]; floor?: string },
  localClass: ModelClass | undefined
): boolean {
  return (targets ?? []).includes('local') && fitsLocalClass(floor, localClass);
}
