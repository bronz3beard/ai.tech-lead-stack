import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// install.sh links .ai/rtk-run, .ai/policies, .ai/hooks and .agents with
// `ln -nfs`. Over a real file or folder (npm init's .ai/rtk-run stand-in or
// workflow copies, or the user's own files) that deletes it or nests the link
// inside it, so install.sh must stop first and change nothing. A real .ai
// folder is fine: it is the project's own, and the links go inside it.
const installer = fileURLToPath(new URL('../../install.sh', import.meta.url));
const scratch = (t, prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

for (const [name, kind] of [['.ai/rtk-run', 'file'], ['.agents', 'folder'], ['.ai', 'file']]) {
  test(`install.sh --link stops when ${name} is a real ${kind}`, (t) => {
    const home = scratch(t, 'tls-home-');
    const target = scratch(t, 'tls-target-');
    const mine = kind === 'folder' ? path.join(target, name, 'mine.md') : path.join(target, name);
    fs.mkdirSync(kind === 'folder' ? path.join(target, name) : path.dirname(mine), { recursive: true });
    fs.writeFileSync(mine, 'mine\n');
    const result = spawnSync('bash', [installer, '--link', target, '--ide', 'none'], {
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(
      result.stderr,
      new RegExp(`${target}/${name} is a real ${kind} .*move out any files you want to keep, remove it, then run install.sh again`)
    );
    assert.deepEqual(fs.readdirSync(target), [name.split('/')[0]], 'install.sh changed the project');
    assert.ok(fs.lstatSync(mine).isFile(), 'the file was replaced');
    assert.equal(fs.readFileSync(mine, 'utf8'), 'mine\n');
    if (kind === 'folder')
      assert.deepEqual(fs.readdirSync(path.join(target, name)), ['mine.md'], 'a link was nested inside');
    assert.deepEqual(fs.readdirSync(home), [], 'install.sh wrote to HOME');
  });
}
