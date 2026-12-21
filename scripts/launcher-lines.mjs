// Which launcher lines are held by no skill. A "line" is a whole unit of the
// launcher (a heading, paragraph, list item, quote or code block). It is
// covered when its skill has the same unit or the boilerplate list names it.
// Units are compared without markers and with single spaces, so a unit the
// skill wraps, renumbers or puts one heading level lower still counts.
//
//   node scripts/launcher-lines.mjs   # each uncovered line of today's launchers
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/is-main.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => fs.readFileSync(path.resolve(root, file), 'utf8');
const list = (dir) => fs.readdirSync(path.join(root, dir)).sort();
const DOMAINS = ['', 'pm-', 'hr-'];

/** One line with single spaces and no heading, list or quote marker. */
export const normalise = (line) =>
  line
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^((>|#+|[-*]|\d+\.) )+/, '');

/**
 * A file's body (no frontmatter, no HTML comments) as units: one per heading,
 * paragraph, list item, quote and code block, each normalised and joined to
 * one line. A code block starts with "```", so prose never equals code.
 */
export function units(file) {
  const body = read(file)
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  let open = [];
  let code = false;
  let quoted = false;
  const close = () => {
    if (open.length) out.push(open.join(' '));
    open = [];
  };
  for (const raw of body.split('\n')) {
    const line = raw.trim().replace(/\\$/, ''); // a hard break is a wrap
    if (/^(```|~~~)/.test(line)) {
      close();
      code = !code;
      if (code) open = ['```'];
    } else if (code) open.push(...line.split(/\s+/).filter(Boolean));
    else {
      const text = normalise(line).replace(/^>$/, '');
      const alone = /^(#+ .*|---+)$/.test(line); // a heading or a rule
      const starts = alone || /^(> ?)*([-*]|\d+\.) /.test(line);
      if (!text || starts || line.startsWith('>') !== quoted) close();
      quoted = line.startsWith('>');
      if (text) open.push(text);
      if (alone) close();
    }
  }
  close();
  return out;
}

// Prettier writes `*emphasis*` as `_emphasis_` in a skill: the same text.
const plain = (text) =>
  text.replace(/(?<![\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])/g, '_$1_');

/** One line per problem in a baseline `{ boilerplate, launchers, notYetMoved }`. */
export function coverageProblems({ boilerplate, launchers, notYetMoved }) {
  const problems = [];
  for (const [name, { skill, lines }] of Object.entries(launchers)) {
    const held = new Set(units(skill).map(plain));
    const waiting = notYetMoved[name] ?? [];
    // A boilerplate entry names the launcher and its skill as placeholders.
    const generic = Object.keys(boilerplate).map((entry) =>
      entry
        .replaceAll('{launcher}', name)
        .replaceAll('{skill}', path.basename(skill, '.md'))
    );
    for (const line of lines) {
      const said = `launcher ${name} line "${line}"`;
      if (!held.has(plain(line))) {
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

/** Today's launchers as the baseline records them: name -> { skill, lines }. */
export function launchersOnDisk() {
  const skills = DOMAINS.flatMap((domain) =>
    list(`.ai/${domain}skills`).map((file) => `.ai/${domain}skills/${file}`)
  );
  const launchers = {};
  for (const dir of DOMAINS.map((domain) => `.agents/${domain}workflows`))
    for (const file of list(dir)) {
      // As the registry does: the first `skillName` that names a skill file.
      const skill = [
        ...read(`${dir}/${file}`).matchAll(/skillName`?: "(.+?)"/g),
      ]
        .map(([, named]) => skills.find((s) => s.endsWith(`/${named}.md`)))
        .find(Boolean);
      const lines = [...new Set(units(`${dir}/${file}`))];
      launchers[path.basename(file, '.md')] = { skill, lines };
    }
  return launchers;
}

/**
 * One line per launcher line that is on disk and not in the baseline, or the
 * other way round. A launcher named in `generated` is a stub and is skipped.
 */
export function driftProblems(baseline, onDisk = launchersOnDisk()) {
  const { launchers, generated } = baseline;
  const decide = 'update the baseline AND decide where the line goes';
  const problems = [];
  for (const name of new Set([
    ...Object.keys(launchers),
    ...Object.keys(onDisk),
  ])) {
    if (generated.includes(name)) continue;
    const recorded = launchers[name]?.lines ?? [];
    const now = onDisk[name]?.lines ?? [];
    for (const line of now.filter((entry) => !recorded.includes(entry)))
      problems.push(`launcher ${name} has a new line "${line}": ${decide}`);
    for (const line of recorded.filter((entry) => !now.includes(entry)))
      problems.push(`launcher ${name} lost the line "${line}": ${decide}`);
  }
  return problems;
}

if (isMain(import.meta.url)) {
  const { boilerplate } = JSON.parse(
    read('scripts/__tests__/fixtures/launcher-baseline.json')
  );
  const launchers = launchersOnDisk();
  const lost = coverageProblems({ boilerplate, launchers, notYetMoved: {} });
  console.log(lost.join('\n') || 'every launcher line is covered');
}
