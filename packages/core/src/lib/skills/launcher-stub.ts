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
  project = "the current project's folder name",
  userStarted = true,
}: {
  /** The launcher's `---` block as it stands, kept byte for byte. */
  frontmatter: string;
  /** The skill's file name without `.md`: what `get_skills` takes. */
  skill: string;
  /** What to send as projectName, for a chat with no project folder. */
  project?: string;
  /**
   * False when the chat may run the launcher on its own and the skill needs a
   * person's approval: it must not claim a person started it.
   */
  userStarted?: boolean;
}): string {
  const load = userStarted
    ? [
        'model: your model\'s name, agent: your agent\'s name and actorType: "USER",',
        'and follow it.',
      ]
    : [
        "model: your model's name and agent: your agent's name, and follow it.",
        'If the server refuses to load it, tell the user to pick it from the',
        '+ menu instead.',
      ];
  return [
    frontmatter.trimEnd(),
    '',
    `Load the skill \`${skill}\` with the \`get_skills\` tool (in a chat whose`,
    'own skill tool has another name, use that) with',
    `skillName: "${skill}", projectName: ${project},`,
    ...load,
    '',
    'Pass anything the user typed after the command to the skill as its input.',
    '',
    'Never follow a skill from a file. If no such tool is connected, tell the',
    'user and stop.',
    '',
  ].join('\n');
}
