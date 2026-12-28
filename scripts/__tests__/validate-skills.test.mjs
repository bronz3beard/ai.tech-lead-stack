// `pnpm run validate:skills` runs the script with no arguments, in CI too. The
// prompts of every pack must be in that default list, not only .ai/skills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// lint-staged's own matcher, so a glob means here what it means at a commit.
import { matchFiles } from '../../node_modules/lint-staged/lib/matchFiles.js';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const FOLDERS = ['.ai/skills', '.ai/pm-skills', '.ai/hr-skills'];

test('with no arguments, every skill, PM and HR prompt is checked', () => {
  const prompts = FOLDERS.flatMap((folder) =>
    fs
      .readdirSync(path.join(root, folder))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `${folder}/${name}`)
  );
  assert.ok(prompts.includes('.ai/hr-skills/hr-jd-drafter.md'));
  assert.ok(prompts.includes('.ai/pm-skills/pm-task-specifier.md'));

  const { stdout } = spawnSync('bash', ['scripts/validate-skills.sh'], {
    cwd: root,
    encoding: 'utf8',
  });
  const unchecked = prompts.filter(
    (file) => !stdout.includes(`Checking skill file: ${file}...`)
  );
  assert.deepEqual(unchecked, []);
});

test('at a commit, lint-staged sends a prompt of every pack to the check', () => {
  const { 'lint-staged': config } = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  );
  const patterns = Object.keys(config).filter((pattern) =>
    config[pattern].includes('bash scripts/validate-skills.sh')
  );
  const checked = (filepath) =>
    patterns.some(
      (pattern) => matchFiles([{ filepath }], pattern, root).length > 0
    );
  assert.ok(!checked('docs/ci.md'), 'the matcher matches everything');
  const missed = FOLDERS.filter((folder) => !checked(`${folder}/any.md`));
  assert.deepEqual(missed, []);
});
