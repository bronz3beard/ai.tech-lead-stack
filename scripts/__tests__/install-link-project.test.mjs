import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// install.sh --link links no skill folder into a project (scripts/link-project.sh).
const clone = fs.realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const names = ['.ai/rtk-run', '.ai/policies', '.ai/hooks', '.agents'];
const link = (t, setUp) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-target-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  setUp(project);
  for (let i = 0; i < 2; i += 1) {
    const linker = path.join(clone, 'scripts/link-project.sh');
    const result = spawnSync('bash', [linker, project], { encoding: 'utf8' });
    const ai = fs.lstatSync(path.join(project, '.ai'));
    assert.ok(!ai.isSymbolicLink(), `project .ai links to ${clone}/.ai`);
    assert.equal(result.status, 0, result.stderr);
    const at = (name) => fs.readlinkSync(path.join(project, name));
    assert.deepEqual(
      names.map(at),
      names.map((n) => path.join(clone, n))
    );
  }
  return project;
};

test('an older whole-folder .ai link is replaced by links to what runs there', (t) => {
  const project = link(t, (dir) =>
    fs.symlinkSync(path.join(clone, '.ai'), path.join(dir, '.ai'))
  );
  const inAi = fs.readdirSync(path.join(project, '.ai')).sort();
  assert.deepEqual(inAi, ['hooks', 'policies', 'rtk-run']);
});

test("a project's own .ai/skills is left alone", (t) => {
  const mine = (dir) => path.join(dir, '.ai/skills/mine.md');
  const project = link(t, (dir) => {
    fs.mkdirSync(path.dirname(mine(dir)), { recursive: true });
    fs.writeFileSync(mine(dir), 'mine\n');
  });
  assert.ok(!fs.lstatSync(path.join(project, '.ai/skills')).isSymbolicLink());
  assert.equal(fs.readFileSync(mine(project), 'utf8'), 'mine\n');
});
