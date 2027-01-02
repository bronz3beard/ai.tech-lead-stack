#!/usr/bin/env node
// Build temporary, standard skill folders for the external quality evaluator.
// The toolbox's own Markdown files and frontmatter contract stay unchanged.
//
// Every source file in .ai/skills, .ai/pm-skills and .ai/hr-skills starts with
// tls-guard comment lines *inside* the YAML frontmatter. Those lines are
// instructions for AI agents reading the raw file; they are not part of the
// skill contract and the YAML parser would reject them as a mapping. The
// temporary evaluation copy drops them, keeps the standard fields the
// evaluator knows (name, description, license, metadata) and leaves the
// source file byte-for-byte untouched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { isMain } from './lib/is-main.mjs';

const coreRequire = createRequire(
  new URL('../packages/core/package.json', import.meta.url)
);
const { parse, stringify } = coreRequire('yaml');
const root = fileURLToPath(new URL('..', import.meta.url));
const outputDir = path.resolve(
  process.env.SKILL_QUALITY_WORKSPACE || path.join(root, '.tmp/skill-quality')
);
const sourceDirs = ['.ai/skills', '.ai/pm-skills', '.ai/hr-skills'];

function splitSkill(markdown, source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  if (!match) throw new Error(`${source}: missing YAML frontmatter`);
  // Drop tls-guard comment lines: they sit inside the frontmatter of every
  // source skill and are agent instructions, not YAML data.
  const yaml = match[1]
    .split('\n')
    .filter((line) => !/^\s*#\s*tls-guard:/i.test(line))
    .join('\n');
  const data = parse(yaml);
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new Error(`${source}: frontmatter must be a mapping`);
  if (typeof data.name !== 'string' || !data.name.trim())
    throw new Error(`${source}: name is required`);
  if (typeof data.description !== 'string' || !data.description.trim())
    throw new Error(`${source}: description is required`);
  return { data, body: markdown.slice(match[0].length) };
}

export function adaptSkill(markdown, source = 'skill.md') {
  const { data, body } = splitSkill(markdown, source);
  // The toolbox's routing fields remain in the source file. Copy only fields
  // that have an equivalent meaning in the standard skill format into the
  // temporary evaluation copy.
  const metadata = {
    author: 'Tech Lead Stack maintainers',
    tags: [data.category, data.domain, data.phase].filter(
      (value) => typeof value === 'string' && value.trim()
    ),
    'tech-lead-stack-source': source,
  };
  const standard = {
    name: data.name,
    description: data.description,
    license: 'MIT',
    metadata,
  };
  return `---\n${stringify(standard)}---\n${body}`;
}

export function skillFiles() {
  return sourceDirs.flatMap((directory) => {
    const absolute = path.join(root, directory);
    if (!fs.existsSync(absolute)) return [];
    return fs
      .readdirSync(absolute, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => path.join(directory, entry.name))
      .sort();
  });
}

export function prepareSkills() {
  const files = skillFiles();
  if (files.length === 0) throw new Error('No skill Markdown files found');
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outputDir, 'reports'), { recursive: true });
  const manifest = [];
  for (const source of files) {
    const name = path.basename(source, '.md');
    const destination = path.join(outputDir, 'skills', name);
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(
      path.join(destination, 'SKILL.md'),
      adaptSkill(fs.readFileSync(path.join(root, source), 'utf8'), source)
    );
    manifest.push({ name, source });
  }
  fs.writeFileSync(
    path.join(outputDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  console.log(`Prepared ${files.length} skills in ${outputDir}/skills`);
  return { outputDir, count: files.length };
}

if (isMain(import.meta.url)) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Usage: node scripts/prepare-skill-quality.mjs');
  } else {
    prepareSkills();
  }
}
