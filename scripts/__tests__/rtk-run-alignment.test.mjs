import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// rtk-run.sh refuses to run a tool until an agent has recorded mission
// alignment in the project (.tls/mission-alignment.json). Listing tools and
// reading help run nothing, so they work in a fresh project too.
const script = fileURLToPath(new URL('../rtk-run.sh', import.meta.url));
const ALIGNMENT = /Mission alignment not recorded yet/;
const fresh = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-fresh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
// rtk may be absent here (CI has none): a stand-in that runs `sh <args>` keeps
// the test on rtk-run's own behaviour, as rtk-run-arguments.test.mjs does.
const fakeRtk = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-fake-rtk-'));
fs.writeFileSync(
  path.join(fakeRtk, 'rtk'),
  '#!/bin/sh\nshift\nexec sh "$@"\n',
  { mode: 0o755 }
);
process.on('exit', () => fs.rmSync(fakeRtk, { recursive: true, force: true }));
const run = (cwd, args, runner = script) =>
  spawnSync('bash', [runner, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${fakeRtk}:${process.env.PATH}` },
  });

test('list and help skip the mission-alignment check', (t) => {
  const project = fresh(t);
  const list = run(project, ['list']);
  assert.equal(list.status, 0, list.stdout);
  assert.match(list.stdout, /validate-skills/);
  for (const flag of ['--help', '-h']) {
    const help = run(project, ['run', flag]);
    assert.equal(help.status, 0, help.stdout);
    assert.match(help.stdout, /Usage: rtk run <tool_name>/);
  }
  // Proxied to the rtk binary's own help, which may be absent here: only the
  // alignment refusal matters.
  for (const flag of ['--help', '-h', 'help'])
    assert.doesNotMatch(run(project, [flag]).stdout, ALIGNMENT);
});

test('running a tool still needs mission alignment', (t) => {
  const result = run(fresh(t), ['run', 'validate-skills']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, ALIGNMENT);
});

// In a linked project `.ai` is a link into the toolbox clone, which every
// linked project shares: a record there is not this project's.
test('the record is read from the project, not from .ai', (t) => {
  const project = fresh(t);
  const tools = { hello: 'echo tool-ran' };
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ rtk: { tools } }));
  fs.mkdirSync(path.join(project, '.ai'));
  fs.writeFileSync(path.join(project, '.ai', '.mission-alignment.json'), '{}\n');
  const shared = run(project, ['run', 'hello']);
  assert.equal(shared.status, 1);
  assert.match(shared.stdout, ALIGNMENT);
  assert.match(shared.stdout, /which writes \.tls\/mission-alignment\.json\./);
  fs.mkdirSync(path.join(project, '.tls'));
  fs.writeFileSync(path.join(project, '.tls', 'mission-alignment.json'), '{}\n');
  const aligned = run(project, ['run', 'hello']);
  assert.equal(aligned.status, 0, aligned.stdout);
  assert.match(aligned.stdout, /tool-ran/);
});

// verify_mission_alignment refuses to write a record in the toolbox's own
// checkout, because every linked project shares it. So the runner asks for none
// there, and still asks in a project that is linked to it.
test('the toolbox checkout needs no record, a linked project does', (t) => {
  const toolbox = fresh(t);
  fs.mkdirSync(path.join(toolbox, 'scripts'));
  fs.mkdirSync(path.join(toolbox, 'docs'));
  const runner = path.join(toolbox, 'scripts', 'rtk-run.sh');
  fs.copyFileSync(script, runner);
  const tools = { hello: 'echo tool-ran' };
  fs.writeFileSync(path.join(toolbox, 'package.json'), JSON.stringify({ rtk: { tools } }));
  for (const cwd of [toolbox, path.join(toolbox, 'docs')]) {
    const own = run(cwd, ['run', 'hello'], runner);
    assert.equal(own.status, 0, own.stdout);
    assert.match(own.stdout, /tool-ran/);
  }
  // Same start of the path, another folder.
  const neighbour = `${toolbox}-project`;
  fs.mkdirSync(neighbour);
  t.after(() => fs.rmSync(neighbour, { recursive: true, force: true }));
  const linked = run(neighbour, ['run', 'hello'], runner);
  assert.equal(linked.status, 1);
  assert.match(linked.stdout, ALIGNMENT);
  // As npm links a command: the folder above the link is not the toolbox.
  const home = fresh(t);
  const project = path.join(home, 'my project');
  fs.mkdirSync(path.join(home, 'bin'));
  fs.mkdirSync(project);
  const command = path.join(home, 'bin', 'lead-run');
  fs.symlinkSync(runner, command);
  const throughLink = run(project, ['run', 'hello'], command);
  assert.equal(throughLink.status, 1, throughLink.stdout);
  assert.match(throughLink.stdout, ALIGNMENT);
  assert.equal(run(toolbox, ['run', 'hello'], command).status, 0);
});
