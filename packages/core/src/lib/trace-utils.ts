// Values that name no project.
const NO_PROJECT_NAMES = ['unknown', 'global', 'all', ''];

/**
 * The project name an event carries, in one form so that events group together:
 * trimmed, lower case, and the last part of a scoped name or a path
 * ("@scope/My_Repo" -> "my-repo"). Null when the caller named none, so an event
 * without a project is not charged to one.
 */
export function projectNameOrNull(
  name: string | undefined | null
): string | null {
  if (typeof name !== 'string') return null;
  const normalized = name.toLowerCase().trim();
  if (NO_PROJECT_NAMES.includes(normalized)) return null;

  return (normalized.split('/').pop() || normalized)
    .replace(/^@/, '')
    .replace(/^ai\./, '')
    .replace(/-(mcp|analytics|llms|bridge|code-review)$/, '')
    .replace(/[^a-z0-9]+/g, '-') // Convert spaces and special chars to dashes
    .replace(/^-|-$/g, ''); // Trim the single leading/trailing dash (runs were collapsed above; `-+$` is quadratic)
}

/**
 * Normalizes a skill name to kebab-case for consistent tracing and lookups.
 *
 * @param name - The raw skill name (e.g., "Planning Expert", "planningExpert")
 * @returns The normalized skill name (e.g., "planning-expert")
 */
export function normalizeSkillName(name: string | undefined | null): string {
  if (!name || typeof name !== 'string' || name.trim() === '') return 'unknown';

  return name
    .toLowerCase()
    .trim()
    .replace(/\.md$/, '')
    .replace(/[^a-z0-9]+/g, '-') // Replace non-alphanumeric with dashes
    .replace(/^-|-$/g, ''); // Trim the single leading/trailing dash (runs were collapsed above; `-+$` is quadratic)
}

/**
 * Checks if a trace should be filtered out from the metrics.
 *
 * Blocks traces that are explicitly "unknown" or match "meta-skill" patterns
 * used by the system for internal tracing or skeletal generation.
 *
 * @param name - The full trace name (e.g., "skill:planning-expert")
 * @param skillName - The extracted skill name (e.g., "planning-expert")
 * @returns True if the trace is a system/meta trace and should be hidden.
 */
export function isSkillTrace(name?: string, skillName?: string): boolean {
  const normalizedName = normalizeSkillName(name);
  const normalizedSkill = normalizeSkillName(skillName);

  // Strictly filter out truly unknown/empty identities
  if (!name && !skillName) return true;
  if (normalizedName === 'unknown' && normalizedSkill === 'unknown')
    return true;

  const forbidden = ['skill', 'skill-md', 'skill-skill', 'generation-skill'];

  // If the trace name is forbidden, block it if skill identity is also forbidden or missing.
  if (forbidden.includes(normalizedName)) {
    if (
      !skillName ||
      normalizedSkill === 'unknown' ||
      forbidden.includes(normalizedSkill)
    ) {
      return true;
    }
  }

  // If the skill itself is a generic placeholder, it's a meta-trace regardless of the trace name
  if (forbidden.includes(normalizedSkill)) {
    return true;
  }

  return false;
}
