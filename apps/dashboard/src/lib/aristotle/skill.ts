import { skillsService } from '@zenithfoundry/tech-lead-stack/skills';
import { parseFrontmatter } from '@zenithfoundry/tech-lead-stack/skills/safe-matter';

/** Name of the skill file, and the name every Aristotle telemetry row carries. */
export const ARISTOTLE_SKILL_NAME = 'aristotle-maieutic-engine';

/**
 * Appended to the skill on the web page only. The skill is written for every
 * client ("use the tools you have"); this page gives the model none, and a
 * model that is not told so tends to act as if it had read the repository or
 * checked a link.
 */
export const WEB_SURFACE_NOTE = `## Where you are running: the Aristotle web page

This is a plain conversation with **no tools**. The skill above is already
loaded: do not try to load it again. You cannot read the user's repository, run
commands, search the web or fetch a URL. So, on this page:

- When the answer depends on code, a manifest or an error you have not been
  shown, ask the user to paste it. Never claim to have read a file.
- Write no URL of your own. List every reference by title, author and search
  phrase, marked \`(unverified, search for it)\`. A URL the user gave you may be
  repeated as theirs.
- When the user wants a change made, say that this page is advisory and that the
  change belongs in a write-capable skill in their editor (e.g.
  \`feature-orchestrator\`).`;

/**
 * Builds the page's system prompt: the shared skill from `.ai/skills/`
 * (frontmatter removed) followed by the web-only note.
 */
export async function loadAristotleSkill(): Promise<string> {
  const skill = await skillsService.readSkill(ARISTOTLE_SKILL_NAME, 'skill');
  const body = skill ? parseFrontmatter(skill.content).content.trim() : '';
  if (!body) {
    throw new Error(
      `Skill "${ARISTOTLE_SKILL_NAME}" is missing from .ai/skills or has no body.`
    );
  }
  return `${body}\n\n${WEB_SURFACE_NOTE}`;
}
