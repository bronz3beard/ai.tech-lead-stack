// `pnpm run validate:skills` runs the script with no arguments, in CI too. The
// prompts of every pack must be in that default list, not only .ai/skills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
