/** What the `/` menu needs from one entry of `.ai/agent-surfaces.json`. */
export type MenuEntry = {
  surface: string;
  ideEligible: boolean;
  summary: string | null;
};

/**
 * Why an entry cannot have its `/` menu line (R-4); empty when it can. A skill
 * is in the menu when it is public or a launcher names it, and the menu shows
 * its `summary:`. The registry generator refuses any problem found here.
 */
export function menuLineProblems(entry: MenuEntry): string[] {
  if (entry.surface !== 'public' && !entry.ideEligible) return [];
  return entry.summary ? [] : ['summary is required'];
}
