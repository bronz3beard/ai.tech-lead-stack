/**
 * Editors whose `/tls:` command cannot prove a person picked it: the command is a
 * file that asks the agent to call `get_skills`, so the server records the run as
 * `unverified` (the file says a person started it) or `agent`, never as `user`.
 * The "Which editors give you user rows" table in docs/web-app.md lists the same
 * editors; a test fails when the two differ.
 */
export const UNVERIFIED_EDITORS: readonly { editor: string; why: string }[] = [
  { editor: 'Cursor', why: 'MCP prompts are not in its slash menu; its skills are files in ~/.cursor/skills.' },
  { editor: 'Continue', why: 'Its commands are launcher files that ask the agent to call get_skills.' },
  { editor: 'Antigravity', why: 'Its workflows are launcher files that ask the agent to call get_skills.' },
  { editor: 'Codex CLI', why: 'It does not support MCP prompts yet (openai/codex#8342).' },
];
