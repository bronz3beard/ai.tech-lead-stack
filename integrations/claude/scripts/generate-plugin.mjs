#!/usr/bin/env node
/**
 * Writes the command files of the Claude plugin in `../plugin`, or zips that
 * folder for Claude's "Upload plugin". Each command is the launcher every other
 * editor gets: it loads its skill through the server, so the plugin holds no
 * skill text. The folder is committed because Claude's directory reads it from
 * the repository; `../tests/plugin.test.mjs` fails when it is out of date.
 * Usage: node integrations/claude/scripts/generate-plugin.mjs [--zip <file>]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderLauncher } from '../../../packages/core/src/lib/skills/launcher-stub.ts';
import { isMain } from '../../../scripts/lib/is-main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../..');
const PLUGIN = path.resolve(here, '../plugin');
/** The packs it holds, and what a chat with no project folder sends for each. */
const PROJECTS = { hr: 'recruiting', pm: 'product', design: 'design' };
const SKILL_FOLDERS = ['.ai/skills', '.ai/pm-skills', '.ai/hr-skills'];
/** A skill in one of these phases loads only when a person started it. */
const APPROVAL_PHASES = ['deploy', 'scale'];

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

function phaseOf(skill) {
  const file = SKILL_FOLDERS.map((folder) => `${folder}/${skill}.md`).find(
    (candidate) => fs.existsSync(path.join(ROOT, candidate))
  );
  if (!file) throw new Error(`no skill file for ${skill}`);
  const found = /^phase:\s*(\S+)\s*$/m.exec(read(file).split('\n---')[0]);
  if (!found) throw new Error(`${file} declares no phase`);
  return found[1];
}

const commandFile = (entry) =>
  renderLauncher({
    frontmatter: [
      '---',
      `name: ${entry.name}`,
      `description: ${JSON.stringify(entry.summary)}`,
      '---',
    ].join('\n'),
    skill: entry.fetchName,
    project: `"${PROJECTS[entry.pack]}"`,
    userStarted: !APPROVAL_PHASES.includes(phaseOf(entry.fetchName)),
  });

/** Every command file, by its path inside the plugin folder. */
export function commandFiles() {
  const { entries } = JSON.parse(read('.ai/agent-surfaces.json'));
  return Object.fromEntries(
    entries
      .filter((entry) => entry.pack in PROJECTS)
      .map((entry) => [`skills/${entry.name}/SKILL.md`, commandFile(entry)])
  );
}

function write() {
  const files = Object.entries(commandFiles());
  // A command whose skill is gone must not stay behind.
  fs.rmSync(path.join(PLUGIN, 'skills'), { recursive: true, force: true });
  for (const [name, text] of files) {
    const file = path.join(PLUGIN, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  console.log(`Wrote ${files.length} commands to ${PLUGIN}`);
}

function zipTo(outFile) {
  const AdmZip = createRequire(path.join(ROOT, 'packages/core/package.json'))(
    'adm-zip'
  );
  const zip = new AdmZip();
  zip.addLocalFolder(PLUGIN, '', (name) => !name.endsWith('.DS_Store'));
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  zip.writeZip(outFile);
  console.log(`Built ${outFile}`);
}

if (isMain(import.meta.url)) {
  const [flag, outFile] = process.argv.slice(2);
  try {
    if (!flag) write();
    else if (flag === '--zip' && outFile) zipTo(path.resolve(outFile));
    else throw new Error('usage: generate-plugin.mjs [--zip <file>]');
  } catch (error) {
    console.error(`generate plugin: ${error.message}`);
    process.exit(1);
  }
}
