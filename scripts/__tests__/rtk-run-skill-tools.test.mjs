import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `rtk.tools` holds a command string for most tools and a
// `{ skill, description }` object for skills. `list` must label a skill, and
// `run` must refuse one with the skill's name instead of running the object.
const script = fileURLToPath(new URL('../rtk-run.sh', import.meta.url));
const project = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-skill-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.tls'));
  fs.writeFileSync(path.join(dir, '.tls', 'mission-alignment.json'), '{}\n');
  const tools = {
    plain: 'echo plain-ran',
    described: { skill: 'skill-one', description: 'Does one thing' },
    bare: { skill: 'skill-two' },
  };
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ rtk: { tools } })
  );
  return dir;
};
const run = (cwd, args) =>
  spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8' });

test('list labels skill entries and never prints [object Object]', (t) => {
  const result = run(project(t), ['list']);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /\[object Object\]/);
  assert.match(result.stdout, /plain +-> echo plain-ran/);
  assert.match(result.stdout, /described +-> skill skill-one: Does one thing/);
  assert.match(result.stdout, /bare +-> skill skill-two\n/);
  // The stack's own skill entries (vertical-slice and others) too.
  assert.match(
    result.stdout,
    /vertical-slice +-> skill vertical-slice-decomposer: /
  );
});

test('run refuses a skill entry and names the skill to load', (t) => {
  const result = run(project(t), ['run', 'described']);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /'described' is a skill, not a command/);
  assert.match(result.stdout, /get_skills tool.*skill-one/);
  assert.doesNotMatch(result.stdout + result.stderr, /syntax error/);
});

test('run refuses a skill entry that comes from the stack', (t) => {
  const result = run(project(t), ['run', 'vertical-slice']);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /get_skills tool.*vertical-slice-decomposer/);
});

test('run still runs a command entry', (t) => {
  const result = spawnSync('bash', [script, 'run', 'plain'], {
    cwd: project(t),
    encoding: 'utf8',
    // rtk may be absent here: a stand-in that runs `sh -c <cmd>` keeps the
    // test on rtk-run's own behaviour.
    env: { ...process.env, PATH: `${fakeRtk(t)}:${process.env.PATH}` },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /plain-ran/);
});

function fakeRtk(t) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-fake-rtk-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bin, 'rtk'), '#!/bin/sh\nshift\nexec sh "$@"\n', {
    mode: 0o755,
  });
  return bin;
}
