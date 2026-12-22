// A settings file that is there but cannot be read (here: a folder in its
// place) is said in one clear line. No program dies with a stack trace.
import { after, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'core');
const HOME = await mkdtemp(path.join(os.tmpdir(), 'settings-unreadable-'));
after(() => rm(HOME, { recursive: true, force: true }));
const FILE = path.join(HOME, '.tech-lead-stack', '.env');
await mkdir(FILE, { recursive: true });
const SAID = `The settings file ${FILE} could not be read (EISDIR).`;

const run = (script, args = []) =>
  spawnSync(process.execPath, ['--import', 'tsx', script, ...args],
    { cwd: CORE, env: { PATH: process.env.PATH, HOME }, encoding: 'utf8', input: '' });
const noTrace = (r) => assert.doesNotMatch(r.stderr + r.stdout, /\n\s+at .*\(|node:internal/);

it('the MCP server says so in one line and does not start', () => {
  const r = run('src/cli/main.ts');
  assert.strictEqual(r.status, 1, r.stderr);
  assert.strictEqual(r.stderr.trim(), SAID);
});

it('the continuity command says so in one line and stops', () => {
  const r = run('src/cli/main.ts', ['continuity']);
  assert.strictEqual(r.status, 1, r.stderr);
  assert.strictEqual(r.stderr.trim(), SAID);
});

it('the reflexion command says so in one line', () => {
  const r = run('scripts/reflexion-loop.ts', ['t']);
  assert.strictEqual(r.status, 4, r.stderr);
  assert.strictEqual(r.stderr.trim(), `[reflexion] error: ${SAID}`);
});

it('doctor reports it as a failed check and goes on', () => {
  const r = run('src/cli/main.ts', ['doctor']);
  noTrace(r);
  assert.match(r.stdout, new RegExp(`✗ Settings file: ${FILE} could not be read \\(EISDIR\\)`));
  assert.match(r.stdout, /Node\.js/);
});

it('init does not crash on it', () => {
  const r = run('src/cli/main.ts', ['init', '--dry-run', '--yes']);
  noTrace(r);
  assert.notStrictEqual(r.status, null);
});

// The throw-away HOME has no editor, so init changes nothing there either way.
it('init --yes ends, leaves the folder as it is, and reports it', async () => {
  const r = run('src/cli/main.ts', ['init', '--yes']);
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok((await stat(FILE)).isDirectory());
  assert.match(r.stdout, new RegExp(`✗ Settings file: ${FILE} could not be read \\(EISDIR\\)`));
});

// In a terminal, init asks for optional settings it then writes to the file.
// The test has no terminal, so the child is told stdin is one.
it('init in a terminal skips its questions in one line', () => {
  const tty = ['--import', 'data:text/javascript,process.stdin.isTTY=true'];
  const r = spawnSync(process.execPath, ['--import', 'tsx', ...tty, 'src/cli/main.ts', 'init'],
    { cwd: CORE, env: { PATH: process.env.PATH, HOME }, encoding: 'utf8', input: '' });
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`  ✗ Settings file: ${FILE} could not be read (EISDIR). The optional extras are skipped. Make it a plain file you can read, or remove it, then run init again.`), r.stdout);
});
