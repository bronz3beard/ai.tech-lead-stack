/**
 * What the registry generator asks of every public skill, in every skill
 * folder, so the `/` menu and `list_skills` can say what a skill is and who it
 * is for. The fields stay optional in `frontmatterSchema` (the web app's skill
 * form imports it); this is the one place they are required.
 */
export type MenuFields = {
  /** The skill's file name, for the message. */
  file: string;
  surface: string;
  audience: string[];
  category: string | null;
};

/** One "<file>: <field> is required" line per missing field. */
export function missingPublicFields(skill: MenuFields): string[] {
  if (skill.surface !== 'public') return [];
  const missing: string[] = [];
  if (skill.audience.length === 0) missing.push('audience');
  if (!skill.category?.trim()) missing.push('category');
  return missing.map((field) => `${skill.file}: ${field} is required`);
}
