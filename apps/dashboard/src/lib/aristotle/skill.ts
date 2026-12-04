import { ARISTOTLE_SKILL_NAME } from '@zenithfoundry/tech-lead-stack/aristotle/outcome';
import { skillsService } from '@zenithfoundry/tech-lead-stack/skills';
import { parseFrontmatter } from '@zenithfoundry/tech-lead-stack/skills/safe-matter';

export { ARISTOTLE_SKILL_NAME };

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
 * Replaces WEB_SURFACE_NOTE when the page gives the model its vendor's web
 * search (ARISTOTLE_WEB_SEARCH). Search is the only tool, so everything about
 * the repository still holds; only the rule about links changes.
 */
export const WEB_SEARCH_SURFACE_NOTE = `## Where you are running: the Aristotle web page

This is a conversation with **one tool: web search**. The skill above is already
loaded: do not try to load it again. You cannot read the user's repository, run
commands or open a page the search did not return. So, on this page:

- When the answer depends on code, a manifest or an error you have not been
  shown, ask the user to paste it. Never claim to have read a file.
- Search before you list references, and only for that: not to answer in the
  user's place. A URL may be written only if a search in this conversation
  returned it, or the user gave it. Copy it exactly; never build or complete one
  from memory. Anything else is listed by title, author and search phrase,
  marked \`(unverified, search for it)\`.
- When the user wants a change made, say that this page is advisory and that the
  change belongs in a write-capable skill in their editor (e.g.
  \`feature-orchestrator\`).`;

/**
 * The shared skill from `.ai/skills/` with its frontmatter removed and nothing
 * added: what an editor agent or a local model receives.
 */
export async function loadAristotleSkillBody(): Promise<string> {
  const skill = await skillsService.readSkill(ARISTOTLE_SKILL_NAME, 'skill');
  const body = skill ? parseFrontmatter(skill.content).content.trim() : '';
  if (!body) {
    throw new Error(
      `Skill "${ARISTOTLE_SKILL_NAME}" is missing from .ai/skills or has no body.`
    );
  }
  return body;
}

/**
 * Builds the page's system prompt: the shared skill followed by the note that
 * matches what the page gives the model (no tools, or web search only).
 */
export async function loadAristotleSkill({
  webSearch = false,
}: { webSearch?: boolean } = {}): Promise<string> {
  const note = webSearch ? WEB_SEARCH_SURFACE_NOTE : WEB_SURFACE_NOTE;
  return `${await loadAristotleSkillBody()}\n\n${note}`;
}
