#!/usr/bin/env node
/**
 * Writes the skill launchers of the Mistral Vibe plugin in `../plugin/skills`.
 * Each launcher is the same stub every other editor gets: it loads its skill
 * through the server's `get_skills` tool and holds no skill text. The folder is
 * committed because Vibe reads plugins from the repository; the test in
 * `../tests/plugin.test.mjs` fails when it is out of date.
 *
 * Usage: node integrations/mistral-vibe/scripts/generate-plugin.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderLauncher } from '../../../packages/core/src/lib/skills/launcher-stub.ts';
import { isMain } from '../../../scripts/lib/is-main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../..');
const PLUGIN = path.resolve(here, '../plugin');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/**
 * Every launcher file, by its path inside the plugin folder. One per
 * `ideEligible` entry in `.ai/agent-surfaces.json`; the launcher text is the
 * shared core stub, so it holds no skill text and names no editor.
 */
export function launcherFiles() {
  const { entries } = JSON.parse(read('.ai/agent-surfaces.json'));
  return Object.fromEntries(
    entries
      .filter((entry) => entry.ideEligible)
      .map((entry) => [
        `skills/${entry.name}/SKILL.md`,
        renderLauncher({
          frontmatter: [
            '---',
            `name: ${entry.name}`,
            `description: ${JSON.stringify(entry.summary)}`,
            '---',
          ].join('\n'),
          skill: entry.fetchName,
        }),
      ])
  );
}

function write() {
  const files = Object.entries(launcherFiles());
  // A launcher whose skill is gone must not stay behind.
  fs.rmSync(path.join(PLUGIN, 'skills'), { recursive: true, force: true });
  for (const [name, text] of files) {
    const file = path.join(PLUGIN, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  console.log(`Wrote ${files.length} launchers to ${PLUGIN}/skills`);
}

if (isMain(import.meta.url)) {
  try {
    write();
  } catch (error) {
    console.error(`generate plugin: ${error.message}`);
    process.exit(1);
  }
}
