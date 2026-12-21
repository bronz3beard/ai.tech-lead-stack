// Which launcher lines are held by no skill. A line is covered when its skill
// has it or the boilerplate list names it. Lines are compared without list or
// quote markers and with single spaces, so a line the skill wraps or renumbers
// still counts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => fs.readFileSync(path.resolve(root, file), 'utf8');

/** One line with single spaces and no list or quote marker. */
export const normalise = (line) =>
  line
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^((>|[-*]|\d+\.) )+/, '');

/** The lines of a file's body (no frontmatter, no blank lines), normalised. */
export const bodyLines = (file) =>
  read(file)
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split('\n')
    .map(normalise)
    .filter(Boolean);

/** One line per problem in a baseline `{ boilerplate, launchers, notYetMoved }`. */
export function coverageProblems({ boilerplate, launchers, notYetMoved }) {
  const problems = [];
  for (const [name, { skill, lines }] of Object.entries(launchers)) {
    const text = bodyLines(skill).join(' ');
    const waiting = notYetMoved[name] ?? [];
    // A boilerplate entry names the launcher and its skill as placeholders.
    const generic = Object.keys(boilerplate).map((entry) =>
      entry
        .replaceAll('{launcher}', name)
        .replaceAll('{skill}', path.basename(skill, '.md'))
    );
    for (const line of lines) {
      const said = `launcher ${name} line "${line}"`;
      if (!text.includes(line)) {
        if (!waiting.includes(line) && !generic.includes(line))
          problems.push(`${said} is in no skill`);
      } else if (waiting.includes(line))
        problems.push(`${said} is in its skill; take it off "not yet moved"`);
    }
    for (const line of waiting.filter((entry) => !lines.includes(entry)))
      problems.push(`launcher ${name} has no baseline line "${line}"`);
  }
  return problems;
}
