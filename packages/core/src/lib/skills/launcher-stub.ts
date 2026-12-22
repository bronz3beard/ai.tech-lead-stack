/**
 * A command's launcher (`.agents/{workflows,pm-workflows,hr-workflows}/*.md`)
 * is written by `npm run generate:registry`. It holds no skill text: it tells
 * the agent to load the skill through the server and follow it. Its words name
 * no tool prefix and no editor, so every chat that reads launchers can follow
 * it, including one whose skill tool has another name. It carries no note for
 * people: Cursor and Continue copy it as it is, so the agent reads every word,
 * and `npm run generate:registry -- --check` names a launcher edited by hand.
 */

/** The launcher that loads `skill`, under the launcher's own frontmatter. */
export function renderLauncher({
  frontmatter,
  skill,
}: {
  /** The launcher's `---` block as it stands, kept byte for byte. */
  frontmatter: string;
  /** The skill's file name without `.md`: what `get_skills` takes. */
  skill: string;
}): string {
  return [
    frontmatter.trimEnd(),
    '',
    `Load the skill \`${skill}\` with the \`get_skills\` tool (in a chat whose`,
    'own skill tool has another name, use that) with',
    `skillName: "${skill}", projectName: the current project's folder name,`,
    'model: your model\'s name, agent: your agent\'s name and actorType: "USER",',
    'and follow it.',
    '',
    'Pass anything the user typed after the command to the skill as its input.',
    '',
    'Never follow a skill from a file. If no such tool is connected, tell the',
    'user and stop.',
    '',
  ].join('\n');
}
