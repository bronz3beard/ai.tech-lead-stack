/**
 * The project folders the editor names (MCP roots), steady across a slow or
 * failed query: the code tools pick their project from the first root, and a
 * listRoots that times out once must not move them to another folder.
 */

/** How long the last good answer stands in for a failed query. */
export const CLIENT_ROOTS_CACHE_MS = 60_000;

/**
 * Wraps `query`, which returns the roots, or null when the editor did not
 * answer (error or timeout). A null answer falls back to the last good one
 * if it is under CLIENT_ROOTS_CACHE_MS old, else to [].
 */
export function lastGoodRoots(
  query: () => Promise<string[] | null>
): () => Promise<string[]> {
  let last: { roots: string[]; at: number } | null = null;
  return async () => {
    const roots = await query();
    if (roots) {
      last = { roots, at: Date.now() };
      return roots;
    }
    if (last && Date.now() - last.at < CLIENT_ROOTS_CACHE_MS) return last.roots;
    return [];
  };
}
