/** Patterns of the scanned repository. */
import path from 'node:path';

/**
 * Whether a pattern fits a path; null when that is not known. Node tries each
 * name that `{1..9999999}` or `+(a|aa)` may stand for, which takes minutes, so
 * only a short pattern with few repeats is tried, and `+(a|b)` for one time.
 */
export function globFits(pattern: string, file: string): boolean | null {
  const isWide =
    pattern.length > 200 ||
    (pattern.match(/\*+/g) ?? []).length > 4 ||
    (pattern.match(/\{/g) ?? []).length > 3 ||
    /\*\(|\{[^}]*\.\./.test(pattern);
  if (isWide) return null;
  const isHit = path.posix.matchesGlob(file, pattern.replaceAll('+(', '@('));
  return isHit || (pattern.includes('+(') ? null : false);
}
