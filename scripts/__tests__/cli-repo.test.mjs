import { it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tsx = path.join(root, 'packages/core/node_modules/.bin/tsx');
const main = path.join(root, 'packages/core/src/cli/main.ts');

// An empty TLS_REPO wins over the settings files, so only the project counts.
const repo = (project) =>
  spawnSync(tsx, [main, 'repo'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, HOME: project, TLS_REPO: '' },
  });

it("repo prints the user's owner/name, or exits 1 with what to ask, or 2 for a bad TLS_REPO", () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-repo-'));
  const none = repo(project);
  assert.strictEqual(none.status, 1, none.stdout + none.stderr);
  assert.match(none.stderr, /Ask the user which repository/);

  fs.writeFileSync(path.join(project, '.env'), 'TLS_REPO="acme/shop"\n');
  const found = repo(project);
  assert.strictEqual(found.status, 0, found.stderr);
  assert.strictEqual(found.stdout, 'acme/shop\n');

  fs.writeFileSync(path.join(project, '.env'), 'TLS_REPO="acme/shop.git"\n');
  const bad = repo(project);
  assert.strictEqual(bad.status, 2, bad.stdout + bad.stderr);
  assert.match(bad.stderr, /TLS_REPO must be owner\/name/);
  fs.rmSync(project, { recursive: true });
});
