/** What the `/` menu needs from one entry of `.ai/agent-surfaces.json`. */
export type MenuEntry = {
  surface: string;
  ideEligible: boolean;
  category?: string | null;
  summary: string | null;
};

/** The longest `/` menu line R-4 allows. */
export const MENU_LINE_MAX = 80;

/**
 * A skill's `/` menu line (R-4): `<category> · <summary>`, or the summary
 * alone for a skill with no category. `install/ide-commands.mjs` keeps a copy
 * for the command files: it is plain JavaScript the server runs at start, and
 * Jest cannot load it, so neither file can import the other.
 */
export function menuLine({
  category,
  summary,
}: {
  category?: string | null;
  summary: string;
}): string {
  return category ? `${category} · ${summary}` : summary;
}

/**
 * Why an entry cannot have its `/` menu line (R-4); empty when it can. A skill
 * is in the menu when it is public or a launcher names it, and the menu shows
 * its `summary:`. The registry generator refuses any problem found here.
 */
export function menuLineProblems(entry: MenuEntry): string[] {
  if (entry.surface !== 'public' && !entry.ideEligible) return [];
  if (!entry.summary) return ['summary is required'];
  const line = menuLine({ category: entry.category, summary: entry.summary });
  return line.length > MENU_LINE_MAX
    ? [`menu line "${line}" is over ${MENU_LINE_MAX} characters`]
    : [];
}
