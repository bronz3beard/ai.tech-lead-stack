// A settings file that is there but cannot be read (here: a folder in its
// place) is said in one clear line. No program dies with a stack trace.
import { after, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readlink, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'core');
const HOME = await mkdtemp(path.join(os.tmpdir(), 'settings-unreadable-'));
after(() => rm(HOME, { recursive: true, force: true }));
const FILE = path.join(HOME, '.tech-lead-stack', '.env');
await mkdir(FILE, { recursive: true });
const SAID = `The settings file ${FILE} could not be read (EISDIR).`;
// An empty toolbox folder: the clone's own .env (real keys, a server
// address) is never read, so doctor makes no network call. --no-rtk: init
// never downloads RTK.
const ROOT = await mkdtemp(path.join(os.tmpdir(), 'settings-root-'));
after(() => rm(ROOT, { recursive: true, force: true }));
await mkdir(path.join(ROOT, '.ai', 'skills'), { recursive: true });
await mkdir(path.join(ROOT, '.agents', 'workflows'), { recursive: true });
const envFor = (home) => ({ PATH: process.env.PATH, HOME: home, TECH_LEAD_STACK_ROOT: ROOT });

// Between the tests below, set-up is synchronous: while this file waits for
// anything there, Node runs the `after` hooks, and the folders above are gone.
const run = (script, args = []) =>
  spawnSync(process.execPath, ['--import', 'tsx', script, ...args],
    { cwd: CORE, env: envFor(HOME), encoding: 'utf8', input: '' });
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
  const r = run('src/cli/main.ts', ['init', '--dry-run', '--yes', '--no-rtk']);
  noTrace(r);
  assert.notStrictEqual(r.status, null);
});

// The throw-away HOME has no editor, so init changes nothing there either way.
it('init --yes ends, leaves the folder as it is, and reports it', async () => {
  const r = run('src/cli/main.ts', ['init', '--yes', '--no-rtk']);
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok((await stat(FILE)).isDirectory());
  assert.match(r.stdout, new RegExp(`✗ Settings file: ${FILE} could not be read \\(EISDIR\\)`));
});

// In a terminal, init asks for optional settings it then writes to the file.
// The test has no terminal, so the child is told stdin is one.
it('init in a terminal skips its questions in one line', () => {
  const tty = ['--import', 'data:text/javascript,process.stdin.isTTY=true'];
  const r = spawnSync(process.execPath, ['--import', 'tsx', ...tty, 'src/cli/main.ts', 'init', '--no-rtk'],
    { cwd: CORE, env: envFor(HOME), encoding: 'utf8', input: '' });
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`  ✗ Settings file: ${FILE} could not be read (EISDIR). The optional extras are skipped. Make it a plain file you can read, or remove it, then run init again.`), r.stdout);
});

// A link to itself (ln -s .env .env): existsSync says it is not there, but it is.
const LOOP_HOME = mkdtempSync(path.join(os.tmpdir(), 'settings-loop-'));
after(() => rm(LOOP_HOME, { recursive: true, force: true }));
const LOOP = path.join(LOOP_HOME, '.tech-lead-stack', '.env');
mkdirSync(path.dirname(LOOP));
symlinkSync('.env', LOOP);
const initIn = (home, args) =>
  spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/main.ts', 'init', '--no-rtk', ...args],
    { cwd: CORE, env: envFor(home), encoding: 'utf8', input: '' });

it('init --dry-run does not offer to create a settings file that is a link loop', () => {
  const r = initIn(LOOP_HOME, ['--dry-run', '--yes']);
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /Create your settings file/);
});

it('init --yes leaves a link loop as it is and reports it in one line', async () => {
  const r = initIn(LOOP_HOME, ['--yes']);
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(await readlink(LOOP), '.env');
  assert.match(r.stdout, new RegExp(`✗ Settings file: ${LOOP} could not be read \\(ELOOP\\)`));
});

// A link into a folder that is not there: nothing to read, nowhere to write.
// The plan says so instead of offering to create it.
const BLOCKED_HOME = mkdtempSync(path.join(os.tmpdir(), 'settings-blocked-'));
after(() => rm(BLOCKED_HOME, { recursive: true, force: true }));
const BLOCKED = path.join(BLOCKED_HOME, '.tech-lead-stack', '.env');
mkdirSync(path.dirname(BLOCKED));
symlinkSync('missing/.env', BLOCKED);
const BLOCKED_SAID = `  · Settings file: ${BLOCKED} is a link into a folder that does not exist. Create that folder, or remove the link, then run init again.`;

for (const args of [['--dry-run', '--yes'], ['--yes']]) {
  it(`init ${args.join(' ')} says a link into a missing folder cannot be written, in one line`, () => {
    const r = initIn(BLOCKED_HOME, [...args, '--no-project']);
    noTrace(r);
    assert.strictEqual(r.status, args.includes('--dry-run') ? 0 : 1, r.stderr);
    assert.doesNotMatch(r.stdout, /Create your settings file|could not be created/);
    assert.ok(r.stdout.includes(BLOCKED_SAID), r.stdout);
  });
}

// A folder you cannot write to: the file cannot be created, said once. In a
// terminal no optional extra is asked for, as there is no file to save it to.
it('init in a terminal says once that the settings file cannot be created', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'settings-readonly-'));
  const folder = path.join(home, '.tech-lead-stack');
  after(async () => {
    await chmod(folder, 0o700);
    await rm(home, { recursive: true, force: true });
  });
  await mkdir(folder, { mode: 0o500 });
  const tty = ['--import', 'data:text/javascript,process.stdin.isTTY=true'];
  const r = spawnSync(process.execPath, ['--import', 'tsx', ...tty, 'src/cli/main.ts', 'init', '--no-rtk', '--no-project'],
    { cwd: CORE, env: envFor(home), encoding: 'utf8', input: '\n' });
  noTrace(r);
  assert.strictEqual(r.status, 1, r.stderr);
  assert.ok(r.stdout.includes(`  ✗ Settings file: ${path.join(folder, '.env')} could not be created (EACCES). Make ${folder} writable, or fix the link, then run init again.`), r.stdout);
  assert.strictEqual(r.stdout.split('✗ Settings file:').length - 1, 1, r.stdout);
  assert.doesNotMatch(r.stdout, /Optional extras/);
});

// ~/.tech-lead-stack is a file, not a folder: no settings file or lock can be
// in it. Each program says so in one line, with no stack trace.
const FILE_HOME = mkdtempSync(path.join(os.tmpdir(), 'settings-notdir-'));
after(() => rm(FILE_HOME, { recursive: true, force: true }));
const NOT_DIR = path.join(FILE_HOME, '.tech-lead-stack');
writeFileSync(NOT_DIR, 'x');
const cliIn = (home, args) =>
  spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/main.ts', ...args],
    { cwd: CORE, env: envFor(home), encoding: 'utf8', input: '' });

it('doctor says the settings folder is a file, and goes on', () => {
  const r = cliIn(FILE_HOME, ['doctor']);
  noTrace(r);
  assert.ok(r.stdout.includes(`✗ Settings file: ${NOT_DIR}/.env cannot be created: ${NOT_DIR} is a file, not a folder\n    → Move or rename that file, then run: npx -y tech-lead-stack@latest init`), r.stdout + r.stderr);
  assert.match(r.stdout, /Node\.js/);
});

for (const [command, ...args] of [['init', '--dry-run', '--yes'], ['init', '--yes'], ['uninstall'], ['uninstall', '--apply']]) {
  it(`${[command, ...args].join(' ')} stops in one line when the settings folder is a file`, () => {
    const skip = command === 'init' ? ['--no-rtk', '--no-project'] : [];
    const r = cliIn(FILE_HOME, [command, ...skip, ...args]);
    noTrace(r);
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    assert.strictEqual(r.stderr, `${NOT_DIR} is a file, not a folder. The toolbox keeps your settings file and install record in that folder: move or rename that file, then run ${command} again.\n`);
    assert.strictEqual(r.stdout, '');
  });
}

// With that file moved away, uninstall runs, and keeps no settings file that
// is not there.
it('uninstall does not say it keeps a settings file that is not there', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'settings-none-'));
  after(() => rm(home, { recursive: true, force: true }));
  const r = cliIn(home, ['uninstall']);
  noTrace(r);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /kept: your settings file/);
});
