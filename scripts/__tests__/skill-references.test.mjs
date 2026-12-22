// Every place that names a skill must name one that exists: `requires` and
// `suggests` in skill frontmatter, `rtk.tools` in package.json, the `skillName`
// a launcher or a skill loads, and .ai/cursor-skills.manifest. Skill and
// launcher text must not name a skill that was removed either.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles, root } from '../lib/text-guard.mjs';

const SKILL_DIRS = ['.ai/skills', '.ai/pm-skills', '.ai/hr-skills'];
const LAUNCHER_DIRS = ['.agents'];
// Skills taken out of the toolbox. Prose cannot be resolved against the skill
// folders, so the names are listed here.
const REMOVED = [
  'capacity-planner',
  'dummy-skill',
  'agent-optimizer',
  'pm-release-note-drafter',
  'pm-design-system-auditor',
  'mission-architect',
  'verification-auditor',
  'pr-design-review-init',
  'competitive-analysis',
];

// A launcher writes `skillName: "x"`, some with backticks around the key.
// `pm-$1` is filled in from the command's argument.
const LOADS = /skillName`?: "([^"$]+)"/g;

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const skillFiles = repoFiles(SKILL_DIRS).filter((f) => f.endsWith('.md'));
const known = new Set(skillFiles.map((f) => path.basename(f, '.md')));
const problems = [];
const check = (name, where) => {
  if (!known.has(name))
    problems.push(`skill-references: ${where} unknown skill ${name}`);
};

test('a launcher may write skillName with or without backticks', () => {
  for (const line of ['skillName: "x"', '   - `skillName`: "x"'])
    assert.deepEqual(
      [...line.matchAll(LOADS)].map(([, name]) => name),
      ['x'],
      `skill-references: \`${line.trim()}\` is not read`
    );
  assert.equal('skillName: "pm-$1"'.match(LOADS), null);
});

test('every skill reference resolves to an existing skill', () => {
  for (const file of skillFiles) {
    const frontmatter = read(file).split(/^---$/m)[1] ?? '';
    for (const [, key, list] of frontmatter.matchAll(
      /^(requires|suggests):\s*\[([^\]]*)\]/gm
    ))
      for (const name of list
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean))
        check(name, `${path.basename(file)} ${key}`);
  }

  const { tools } = JSON.parse(read('package.json')).rtk;
  for (const [tool, cmd] of Object.entries(tools)) {
    const name =
      typeof cmd === 'string'
        ? cmd.match(/\.ai\/(?:pm-|hr-)?skills\/(\S+)\.md/)?.[1]
        : cmd.skill;
    if (name) check(name, `package.json rtk.tools "${tool}" names`);
  }

  for (const file of [...skillFiles, ...repoFiles(LAUNCHER_DIRS)]) {
    const text = read(file);
    for (const [, name] of text.matchAll(LOADS)) check(name, `${file} loads`);
    for (const name of REMOVED)
      if (text.includes(name))
        problems.push(`skill-references: ${file} names removed skill ${name}`);
  }

  const manifest = '.ai/cursor-skills.manifest';
  for (const line of read(manifest).split('\n')) {
    const target = line.startsWith('#') ? undefined : line.split('|')[1];
    if (target && !fs.existsSync(path.join(root, target)))
      problems.push(
        `skill-references: ${manifest} names unknown skill ${path.basename(target, '.md')}`
      );
  }

  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
