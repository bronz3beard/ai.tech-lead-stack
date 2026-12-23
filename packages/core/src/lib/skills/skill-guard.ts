/**
 * The guard at the top of every skill source in a clone. It tells an agent
 * that opened the file to stop and load the skill with `get_skills` instead.
 * The lines are YAML comments inside the frontmatter, right after the opening
 * `---`, so gray-matter, the validator, markdownlint and prettier ignore them.
 * The registry generator writes them (`--check` fails when one is missing or
 * edited), and the server strips them from everything it serves.
 */
const GUARD = /^# tls-guard:.*\r?\n/gm;

export const guardLines = (name: string) => [
  '# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.',
  `# tls-guard: Load it with the MCP tool get_skills (skillName: ${name}). If MCP is not connected, tell the user and stop.`,
  '# tls-guard: Edit this file only if your task is to change the skill itself.',
];

/** Skill text as it is served and measured: without the guard lines. */
export const stripGuard = (text: string) => text.replace(GUARD, '');

/** The source of skill `name` with its guard in place, and nowhere else. */
export function withGuard(text: string, name: string): string {
  const bare = stripGuard(text);
  // The file's own line ending is kept: with only `\n` looked for, a file
  // saved with Windows endings got no guard and `--check` still passed.
  const open = /^---(\r?\n)/.exec(bare);
  if (!open) return bare;
  const [first, eol] = open;
  return `---${eol}${guardLines(name).join(eol)}${eol}${bare.slice(first.length)}`;
}
