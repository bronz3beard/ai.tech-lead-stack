import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A target folder that does not exist (a typo in the path) must stop
// install.sh before any change. It used to fall back to the current folder.
const installer = fileURLToPath(new URL('../../install.sh', import.meta.url));
const scratch = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('install.sh --link stops when the target folder does not exist', (t) => {
  const home = scratch(t, 'tls-home-');
  const cwd = scratch(t, 'tls-cwd-');
  const missing = path.join(cwd, 'no-such-folder');
  const result = spawnSync(
    'bash',
    [installer, '--link', missing, '--ide', 'none'],
    {
      cwd,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
      // Without the check the installer runs a full install into `cwd`.
      timeout: 20_000,
    }
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(
    result.stderr,
    new RegExp(`Target folder does not exist: ${missing}`)
  );
  assert.deepEqual(
    fs.readdirSync(cwd),
    [],
    'install.sh changed the current folder'
  );
  assert.deepEqual(fs.readdirSync(home), [], 'install.sh wrote to HOME');
});
