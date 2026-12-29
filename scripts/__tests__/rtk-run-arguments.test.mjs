import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `rtk-run.sh run <tool> [args...]` must hand every argument to the tool as it
// was given: one argument stays one argument, and the shell reads nothing in it.
const script = fileURLToPath(new URL('../rtk-run.sh', import.meta.url));
const HARD = [
  'Billing v2 (inferred)',
  'Sign in:3-5',
  'a;b',
  '$HOME',
  '*',
  'it\'s "quoted"',
  '',
  'two  spaces',
];

const project = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-run-args-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.tls'));
  fs.writeFileSync(path.join(dir, '.tls', 'mission-alignment.json'), '{}\n');
  fs.writeFileSync(
    path.join(dir, 'print-args.js'),
    'console.log(JSON.stringify(process.argv.slice(2)));\n'
  );
  fs.writeFileSync(path.join(dir, 'first.txt'), 'first-file\n');
  fs.writeFileSync(path.join(dir, 'a name (1).txt'), 'second-file\n');
  const tools = { args: 'node print-args.js', show: 'cat first.txt' };
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ rtk: { tools } })
  );
  return dir;
};

// rtk may be absent here: a stand-in that runs `sh <args>` keeps the test on
// rtk-run's own behaviour.
const fakeRtk = (t) => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-fake-rtk-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bin, 'rtk'), '#!/bin/sh\nshift\nexec sh "$@"\n', {
    mode: 0o755,
  });
  return bin;
};
const run = (t, cwd, args) =>
  spawnSync('bash', [script, 'run', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${fakeRtk(t)}:${process.env.PATH}` },
  });
const printed = (result) => {
  const line = result.stdout.split('\n').find((l) => l.startsWith('['));
  assert.ok(line, `no argument list printed: ${result.stdout}${result.stderr}`);
  return JSON.parse(line);
};

test('a tool gets every argument as it was given', (t) => {
  const result = run(t, project(t), ['args', ...HARD]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(printed(result), HARD);
});

test('a tool run with no argument gets none', (t) => {
  const result = run(t, project(t), ['args']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(printed(result), []);
});

test("no stack tool needs one of the toolbox's package scripts", () => {
  // In a linked project `npm run <name>` looks in that project's package.json,
  // and npm keeps the tool's flags for itself.
  const { rtk } = JSON.parse(
    fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  );
  for (const [tool, command] of Object.entries(rtk.tools))
    assert.doesNotMatch(String(command), /^(npm|pnpm|yarn) /, tool);
});

test('a `cat` tool reads a file whose name has spaces and brackets', (t) => {
  const result = run(t, project(t), ['show', 'a name (1).txt']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /first-file\nsecond-file\n/);
});

test('a stack tool gets an argument with spaces and brackets as one', (t) => {
  // delivery-forecast is a tool of the stack; the project has no such entry.
  const result = run(t, project(t), [
    'delivery-forecast',
    '--weekly',
    '4,6,5,7,3',
    '--scope',
    'Sign in (web):3-5',
    '--start',
    '2026-06-01',
  ]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Sign in \(web\)/);
  assert.doesNotMatch(result.stdout + result.stderr, /syntax error/);
});

test('the tool decides the exit code', (t) => {
  const result = run(t, project(t), ['delivery-forecast', '--no-such-flag']);
  assert.equal(result.status, 2, result.stdout + result.stderr);
});
