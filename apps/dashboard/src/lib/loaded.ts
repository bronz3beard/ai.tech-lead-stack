/**
 * One card's data, or why it is missing. A card whose query failed shows the
 * failure, never zeros, and one failing query does not take the page down (#255).
 */
export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };

/** A Prisma error code such as P2022 (column missing); the message is logged, not shown. */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const { code } = error as { code: unknown };
  return typeof code === 'string' ? code : undefined;
}

/** Runs one card's query. The full error goes to the server log; the page gets its code. */
export async function load<T>(card: string, query: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await query };
  } catch (error) {
    console.error(`[dashboard] ${card} failed to load:`, error);
    const code = errorCode(error);
    return { ok: false, error: `${card} could not be loaded${code ? ` (database error ${code})` : ''}.` };
  }
}
