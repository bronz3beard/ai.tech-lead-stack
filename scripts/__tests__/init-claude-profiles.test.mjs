// `init` with more than one Claude Code profile (CLAUDE_CONFIG_DIR), from the
// built bundle, in a scratch HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const bundle = path.join(repoRoot, 'packages/core/dist/mcp-server.mjs');

/** A gateway that starts this toolbox and passes on its tools only. */
const gateway = {
  command: 'node',
  args: ['/opt/my-gate/index.js'],
  env: { DOWNSTREAM_MCP: JSON.stringify({ command: 'node', args: [bundle] }) },
};

/**
 * A home with the default profile and `~/.claude-work`, both on the gateway.
 * The `claude` CLI is off the PATH, so `init` writes the config files itself.
 */
function setup(t, { work = { mcpServers: { 'my-gate': gateway } } } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-profiles-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const workDir = path.join(home, '.claude-work');
  const bin = path.join(home, 'bin');
  for (const dir of ['.claude/commands', '.claude-work', 'bin'])
    fs.mkdirSync(path.join(home, dir), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  const files = {
    main: path.join(home, '.claude.json'),
    work: path.join(workDir, '.claude.json'),
  };
  fs.writeFileSync(
    files.main,
    JSON.stringify({ mcpServers: { 'my-gate': gateway } })
  );
  fs.writeFileSync(files.work, JSON.stringify(work));
  const run = (command, args, env = {}) => {
    const base = {
      ...process.env,
      HOME: home,
      DATABASE_URL: '',
      DIRECT_URL: '',
    };
    delete base.CLAUDE_CONFIG_DIR;
    const done = spawnSync(command, args, {
      cwd: home,
      encoding: 'utf8',
      env: { ...base, PATH: `${bin}:/usr/bin:/bin`, ...env },
    });
    assert.equal(done.status, 0, done.stdout + done.stderr);
    return done.stdout;
  };
  const flags = ['--ide', 'claude-code', '--yes', '--no-rtk', '--no-project'];
  // `profile` is 'main', 'work', or the environment of another one.
  const cli = (profile, ...args) =>
    run(
      process.execPath,
      [bundle, ...args],
      { main: {}, work: { CLAUDE_CONFIG_DIR: workDir } }[profile] ?? profile
    );
  return {
    home,
    workDir,
    files,
    run,
    cli,
    flags,
    init: (profile) => cli(profile, 'init', ...flags),
    shareCommands: () =>
      fs.symlinkSync(
        path.join(home, '.claude/commands'),
        path.join(workDir, 'commands')
      ),
    /** Command files as an earlier install wrote them, through the gateway. */
    writeCommands: () =>
      run(process.execPath, [
        path.join(repoRoot, 'scripts/generate-ide-commands.mjs'),
        ...['--out', path.join(home, '.claude/commands/tls')],
        ...['--server', 'my-gate', '--packs', 'developer', '--record'],
      ]),
    hasCommands: () =>
      fs.existsSync(path.join(home, '.claude/commands/tls/ask.md')),
    servers: (profile) =>
      Object.keys(
        JSON.parse(fs.readFileSync(files[profile], 'utf8')).mcpServers ?? {}
      ),
  };
}

test('init reads and writes the config of the profile CLAUDE_CONFIG_DIR names', (t) => {
  const { init, servers } = setup(t);
  init('main');
  assert.deepEqual(servers('main'), ['my-gate', 'tls']);
  assert.deepEqual(servers('work'), ['my-gate']);
  init('work');
  assert.deepEqual(servers('work'), ['my-gate', 'tls']);
});

test('init keeps shared command files until the other profile has "tls" too', (t) => {
  const { init, shareCommands, writeCommands, hasCommands, workDir } = setup(t);
  shareCommands();
  writeCommands();
  const first = init('main');
  assert.ok(hasCommands(), 'the work profile lost its /tls: commands');
  assert.ok(first.includes(`CLAUDE_CONFIG_DIR="${workDir}"`), first);
  init('work');
  assert.ok(!hasCommands(), 'command files left although both have "tls"');
});

test('init from the second profile keeps the files the default one still uses', (t) => {
  const { init, shareCommands, writeCommands, hasCommands } = setup(t);
  shareCommands();
  writeCommands();
  const first = init('work');
  assert.ok(hasCommands(), 'the default profile lost its /tls: commands');
  assert.match(first, /without CLAUDE_CONFIG_DIR/);
  init('main');
  assert.ok(!hasCommands());
});

test('init removes command files no other profile can use', async (t) => {
  await t.test('the other profile has its own commands folder', (t) => {
    const { init, writeCommands, hasCommands } = setup(t);
    writeCommands();
    init('main');
    assert.ok(!hasCommands());
  });
  await t.test('the other profile has no such server', (t) => {
    const { init, shareCommands, writeCommands, hasCommands } = setup(t, {
      work: { mcpServers: {} },
    });
    shareCommands();
    writeCommands();
    init('main');
    assert.ok(!hasCommands());
  });
});

test('init counts a server the other profile has for one project only', (t) => {
  const { init, shareCommands, writeCommands, hasCommands } = setup(t, {
    work: { projects: { '/code/app': { mcpServers: { 'my-gate': gateway } } } },
  });
  shareCommands();
  writeCommands();
  init('main');
  assert.ok(hasCommands(), 'the work profile lost its /tls: commands');
});

test('uninstall takes "tls" out of the profile it runs for', (t) => {
  const { cli, servers, files } = setup(t);
  const npm = { command: 'npx', args: ['-y', 'tech-lead-stack@3'] };
  for (const file of Object.values(files))
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { tls: npm } }));
  cli('work', 'uninstall', '--apply');
  assert.deepEqual(servers('work'), []);
  assert.deepEqual(servers('main'), ['tls']);
});

test('install.sh --mcp-name registers in the profile CLAUDE_CONFIG_DIR names', (t) => {
  const { home, run, servers, workDir } = setup(t, { work: {} });
  const args = ['--link', path.join(home, 'project'), '--ide', 'claude-code'];
  fs.mkdirSync(path.join(home, 'project'));
  run(
    'bash',
    [
      path.join(repoRoot, 'install.sh'),
      ...args,
      '--ide-only',
      '--mcp-name',
      'x',
    ],
    { CLAUDE_CONFIG_DIR: workDir }
  );
  assert.deepEqual(servers('work'), ['x']);
  assert.deepEqual(servers('main'), ['my-gate']);
});

test('init sees a profile that links only the tls command folder', (t) => {
  const { home, workDir, init, writeCommands, hasCommands } = setup(t);
  writeCommands();
  fs.mkdirSync(path.join(workDir, 'commands'));
  fs.symlinkSync(
    path.join(home, '.claude/commands/tls'),
    path.join(workDir, 'commands/tls')
  );
  init('main');
  assert.ok(hasCommands(), 'the work profile lost its /tls: commands');
});

test('CLAUDE_CONFIG_DIR=~/.claude is another profile than the default one', (t) => {
  const { home, cli, flags, writeCommands, hasCommands } = setup(t);
  writeCommands();
  const dir = path.join(home, '.claude');
  const config = { mcpServers: { 'my-gate': gateway } };
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify(config));
  cli({ CLAUDE_CONFIG_DIR: dir }, 'init', ...flags);
  assert.ok(hasCommands(), 'the default profile lost its /tls: commands');
});

test('a "tls" server that is not the toolbox does not replace the files', (t) => {
  const { init, shareCommands, writeCommands, hasCommands } = setup(t, {
    work: { mcpServers: { 'my-gate': gateway, tls: { url: 'https://x.dev' } } },
  });
  shareCommands();
  writeCommands();
  init('main');
  assert.ok(hasCommands(), 'the work profile lost its /tls: commands');
});
