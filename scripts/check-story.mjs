#!/usr/bin/env node
/**
 * @file check-story.mjs
 * @description Deterministic completeness check of a user story against the
 * story template in .ai/skills/user-story-template.md and its ten rules, so
 * that a story is complete before it is sliced.
 *
 * Read-only: it writes nothing. Prints "PASS: …" or the list of gaps. Node
 * built-ins only.
 *
 * Usage:
 *   node scripts/check-story.mjs [--template <template skill>] <story.md | ->
 *
 * Exit codes: 0 pass · 1 gaps found · 2 usage.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';
import { readTemplate } from './slice/tokenize.mjs';

export const EXIT_FAIL = 1;
export const EXIT_USAGE = 2;
export const TEMPLATE_SKILL = fileURLToPath(
  new URL('../.ai/skills/user-story-template.md', import.meta.url)
);

const HEADING = /^#{1,3} \S.*$/;
const FENCE = /^\s*```/;
const PLACEHOLDER = /\{[^{}\n]+\}/g;
const STORY_LINE = /^As an? .+, I want .+, so that .+/i;
const CRITERION = /^- \*\*(AC\d+)\*\*\s*(.*)$/;
const GIVEN_WHEN_THEN = /^Given\b.+\bwhen\b.+\bthen\b.+/i;
const RULE = /^### Rule \d+: \S/;
const EXAMPLE = /^- \*\*Example:\*\*\s*\S/;
const NONE = /^none\.?$/i;
/** Sections that must say something: the word None is not an answer. */
const NEVER_NONE = ['## Problem', '### Feature-specific'];

/**
 * Splits Markdown into its sections, in order. A block is one paragraph or one
 * list item with its wrapped lines joined, so a formatter's line breaks do not
 * change the result.
 *
 * @param {string} text
 * @returns {{ heading: string, blocks: string[] }[]}
 */
export function sections(text) {
  const out = [];
  let fenced = false;
  let open = false;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced;
    if (!fenced && HEADING.test(line)) {
      out.push({ heading: line.trim(), blocks: [] });
      open = false;
      continue;
    }
    const blocks = out.at(-1)?.blocks;
    if (!blocks || line.trim() === '') {
      open = false;
      continue;
    }
    if (open && !/^\s*- /.test(line))
      blocks[blocks.length - 1] += ` ${line.trim()}`;
    else blocks.push(line.trim());
    open = true;
  }
  return out;
}

/** Rules for the body of one section: `(blocks, isNone) => gaps`. */
const BODY_RULES = {
  '## Story': (body) =>
    body.some((block) => STORY_LINE.test(block))
      ? []
      : [
          '## Story: no line in the form "As a <actor>, I want <action>, so that <benefit>."',
        ],
  '## Open questions': (body, isNone) =>
    isNone
      ? []
      : [
          `## Open questions: ${body.length} left. A complete story holds None here.`,
        ],
  '## Acceptance criteria': (body) => {
    const criteria = body.map((block) => CRITERION.exec(block)).filter(Boolean);
    if (criteria.length === 0)
      return [
        '## Acceptance criteria: no criterion with an id, such as "- **AC1** Given …, when …, then …"',
      ];
    return criteria
      .filter(([, , text]) => !GIVEN_WHEN_THEN.test(text))
      .map(([, id]) => `${id} is not Given-When-Then.`);
  },
};

/**
 * All gaps between a story and the template's ten completeness rules.
 *
 * @param {string} storyText The story Markdown.
 * @param {string} templateText The story template.
 * @returns {string[]} One message per gap; empty when the story is complete.
 */
export function checkStory(storyText, templateText) {
  const story = sections(storyText);
  const gaps = [];
  if (!/^# Story: \S/.test(story[0]?.heading ?? ''))
    gaps.push('The first line must be "# Story: <title>".');

  // Headings with a placeholder (the title, the rules) vary per story.
  const fixed = sections(templateText).filter((s) => !s.heading.includes('{'));
  let last = -1;
  for (const { heading, blocks } of fixed) {
    const at = story.findIndex((s) => s.heading === heading);
    if (at < 0) {
      gaps.push(`Missing section: ${heading}`);
      continue;
    }
    if (at < last) gaps.push(`Section out of order: ${heading}`);
    last = Math.max(last, at);
    // No body in the template: the subsections hold the content.
    if (blocks.length === 0) continue;
    const body = story[at].blocks;
    const isNone = body.length === 1 && NONE.test(body[0]);
    if (body.length === 0)
      gaps.push(`Empty section: ${heading} (write its content, or None)`);
    else if (isNone && NEVER_NONE.includes(heading))
      gaps.push(`${heading} cannot be None.`);
    else gaps.push(...(BODY_RULES[heading]?.(body, isNone) ?? []));
  }

  const rules = story.filter((s) => RULE.test(s.heading));
  if (rules.length === 0)
    gaps.push('## Business rules: no rule, such as "### Rule 1: <the rule>"');
  for (const rule of rules)
    if (!rule.blocks.some((block) => EXAMPLE.test(block)))
      gaps.push(`No example under "${rule.heading}"`);

  const prose = storyText
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
  for (const placeholder of new Set(prose.match(PLACEHOLDER) ?? []))
    gaps.push(`Unfilled placeholder: ${placeholder}`);
  return gaps;
}

/**
 * Parses the command line. See the file header for usage.
 *
 * @param {string[]} argv Arguments after `node check-story.mjs`.
 * @returns {{ template: string | null, file: string }} `file` is a path, or
 *   `-` for stdin.
 * @throws {Error} On an unknown flag or a missing value or file.
 */
export function parseArgs(argv) {
  const opts = { template: null, file: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--template') {
      if (!argv[i + 1]) throw new Error('--template needs a path');
      opts.template = argv[++i];
    } else if (!opts.file && (arg === '-' || !arg.startsWith('--')))
      opts.file = arg;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!opts.file) throw new Error('a story file (or -) is required');
  return opts;
}

/**
 * Runs the check and prints the result. Returns the exit code instead of
 * exiting, so a test can call it.
 *
 * @param {string[]} argv Arguments after `node check-story.mjs`.
 * @returns {number} 0 pass, `EXIT_FAIL` gaps, `EXIT_USAGE` bad arguments or an
 *   unreadable file.
 */
export function main(argv) {
  let templateText;
  let text;
  try {
    const opts = parseArgs(argv);
    templateText = readTemplate(
      readFileSync(opts.template ?? TEMPLATE_SKILL, 'utf8')
    );
    // File descriptor 0 is stdin, so a story can be piped in.
    text = readFileSync(opts.file === '-' ? 0 : opts.file, 'utf8');
  } catch (err) {
    process.stderr.write(
      `${err.message}\nSee the header of check-story.mjs for usage.\n`
    );
    return EXIT_USAGE;
  }

  const gaps = checkStory(text, templateText);
  if (gaps.length > 0) {
    process.stdout.write(
      `FAIL (${gaps.length})\n${gaps.map((gap) => `- ${gap}`).join('\n')}\n`
    );
    return EXIT_FAIL;
  }
  const count = (pattern) => (text.match(pattern) ?? []).length;
  process.stdout.write(
    `PASS: ${count(/^- \*\*AC\d+\*\*/gm)} acceptance criteria, ${count(/^### Rule \d+:/gm)} business rules\n`
  );
  return 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
