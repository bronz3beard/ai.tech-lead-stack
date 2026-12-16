/**
 * @file tokenize.mjs
 * @description Splits slice Markdown into structure tokens, and reads the slice
 * template out of the template skill. Used by scripts/check-slice.mjs.
 * Node built-ins only.
 */

import { fileURLToPath } from 'node:url';

/** The skill that holds the one slice template. */
export const TEMPLATE_SKILL = fileURLToPath(
  new URL('../../.ai/skills/vertical-slice-template.md', import.meta.url)
);

/** `#`, `##` or `###` heading; captures the hashes and the heading text. */
const HEADING = /^(#{1,3}) (.+)$/;
/** `- **Label:** value` field line; captures the label and its value. */
const LABEL = /^\s*- \*\*([^*]+):\*\*\s?(.*)$/;
/** Opening or closing code fence. */
const FENCE = /^\s*```/;
/** The text fence under this heading is the technical prompt. */
export const PROMPT_HEADING = '## Technical prompt';
/** The template sits in a text fence between these two markers. */
const VERBATIM =
  /<!-- slm-gate:verbatim-start -->\s*(`{3,})text\n([\s\S]*?)\n\1\s*<!-- slm-gate:verbatim-end -->/;

/**
 * One structural line of a slice or of the template.
 *
 * @typedef {object} Token
 * @property {'title' | 'heading' | 'label' | 'line' | 'prompt'} kind
 *   `title` is the `#` heading, `heading` a `##` or `###` heading, `label` a
 *   `- **Label:** value` field, `prompt` a line of the technical prompt, and
 *   `line` any other non-empty line.
 * @property {string} text Whole line; for a `label`, the label name only.
 * @property {string | null} section The enclosing `## …` heading line.
 * @property {string | null} block The enclosing `### …` heading text.
 * @property {string} [value] `label` only: the trimmed text after the label.
 * @property {string} [line] `label` only: the raw line.
 */

/**
 * Splits Markdown into structure tokens. Lines inside code fences are skipped,
 * except the technical prompt's text fence, whose lines are `prompt` tokens.
 * Blank lines and `---` rules are dropped.
 *
 * @param {string} markdown Slice or template Markdown.
 * @returns {Token[]} Tokens in document order.
 */
export function tokenize(markdown) {
  const out = [];
  let inFence = false;
  let inPrompt = false;
  // True from the prompt heading until the next heading of any level.
  let afterPromptHeading = false;
  let section = null;
  let block = null;

  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) {
      // Only a text fence opened under the prompt heading holds the prompt.
      if (!inFence && afterPromptHeading && /^\s*```text\s*$/.test(line))
        inPrompt = true;
      if (inFence) inPrompt = false;
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      if (inPrompt) out.push({ kind: 'prompt', text: line, section, block });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (level === 2) {
        section = line;
        block = null;
      }
      if (level === 3) block = heading[2];
      afterPromptHeading = line === PROMPT_HEADING;
      const kind = level === 1 ? 'title' : 'heading';
      out.push({ kind, text: line, section, block });
      continue;
    }

    const label = LABEL.exec(line);
    if (label) {
      const [, text, value] = label;
      out.push({
        kind: 'label',
        text,
        value: value.trim(),
        section,
        block,
        line,
      });
      continue;
    }

    if (line.trim() && line.trim() !== '---')
      out.push({ kind: 'line', text: line, section, block });
  }
  return out;
}

/**
 * Takes the slice template out of the template skill's verbatim text fence.
 *
 * @param {string} skillText Contents of the template skill.
 * @returns {string} The template Markdown.
 * @throws {Error} When the skill holds no template between the markers.
 */
export function readTemplate(skillText) {
  const found = VERBATIM.exec(skillText);
  if (!found)
    throw new Error(
      'no slice template found: expected a text fence between the verbatim markers'
    );
  return `${found[2]}\n`;
}
