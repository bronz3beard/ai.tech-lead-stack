// What `init` finds, keeps and records when it runs again, or somewhere else.
// From source, with a throw-away HOME, a toolbox folder that is a clone or an
// npm package as the test needs, and a PATH with a fake `rtk` and no `claude`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { refreshInstalledSurfaces } from '../../packages/core/src/install/refresh.mjs';
import { packageVersion } from '../../packages/core/src/install/version.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const main = path.join(repo, 'packages/core/src/cli/main.ts');
const tsx = pathToFileURL(
  createRequire(path.join(repo, 'packages/core/package.json')).resolve('tsx')
).href;

const prompts = {
  command: 'npx',
  args: ['-y', 'tech-lead-stack@3'],
  env: { TLS_SERVE: 'prompts' },
};

function world(t) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'again-')));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const at = (...parts) => path.join(top, ...parts);
  const home = at('home');
  for (const dir of ['home', 'bin', 'npm', 'clone/.git'])
    fs.mkdirSync(at(dir), { recursive: true });
  // The same files twice: as the npm package has them, and as a clone.
  for (const root of ['npm', 'clone'])
    for (const dir of ['.ai', '.agents'])
      fs.symlinkSync(path.join(repo, dir), at(root, dir));
  const server = at('clone/packages/core/dist/mcp-server.mjs');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, '');
  fs.symlinkSync(process.execPath, at('bin/node'));
  fs.writeFileSync(
    at('bin/rtk'),
    `#!/bin/sh\n[ "$1" = --version ] && echo "rtk 0.50.0" || echo "$@" >> "${at('rtk-calls')}"\n`,
    { mode: 0o755 }
  );
  const node = (args, { from = 'npm', cwd = home, env = {} } = {}) => {
    const run = spawnSync(process.execPath, args, {
      cwd,
      encoding: 'utf8',
      env: {
        PATH: `${at('bin')}:/usr/bin:/bin`,
        HOME: home,
        TECH_LEAD_STACK_ROOT: at(from),
        ...env,
      },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    return run.stdout;
  };
  const cli = (args, where) => node(['--import', tsx, main, ...args], where);
  const recordFile = path.join(home, '.tech-lead-stack/installed.json');
  return {
    at,
    home,
    node,
    cli,
    recordFile,
    init: (args = [], where = {}) => cli(['init', '--yes', ...args], where),
    check: (id) =>
      JSON.parse(cli(['doctor', '--json'])).checks.find((c) => c.id === id),
    editor: (dir) => fs.mkdirSync(path.join(home, dir), { recursive: true }),
    write: (file, value) =>
      fs.writeFileSync(path.join(home, file), JSON.stringify(value)),
    servers: (file) => {
      const full = path.join(home, file);
      if (!fs.existsSync(full)) return [];
      return Object.keys(JSON.parse(fs.readFileSync(full)).mcpServers ?? {});
    },
    project: (name) => {
      fs.mkdirSync(at(name, '.git'), { recursive: true });
      return at(name);
    },
    record: () => JSON.parse(fs.readFileSync(recordFile, 'utf8')),
    rtkCalls: () =>
      fs.existsSync(at('rtk-calls'))
        ? fs.readFileSync(at('rtk-calls'), 'utf8')
        : '',
    /** What the MCP server of that install does when it starts. */
    refresh: async (from) => {
      const { status } = await refreshInstalledSurfaces({
        root: at(from),
        version: await packageVersion(),
        env: {},
        home,
        recordFile,
        lockFile: path.join(home, '.tech-lead-stack/refresh.lock'),
        log: () => {},
      });
      return status;
    },
  };
}

test('doctor finds the editors init finds, before anything is configured in them', async (t) => {
  await t.test('Cursor with no mcp.json yet', (t) => {
    const w = world(t);
    w.editor('.cursor');
    assert.match(w.init(['--dry-run']), /Cursor: add the toolbox/);
    assert.equal(w.check('editors'), undefined, 'no editor found');
    assert.match(
      w.check('cursor-mcp')?.title ?? '',
      /Cursor: installed, toolbox not added/
    );
  });
  await t.test('Codex, which init gives hooks only', (t) => {
    const w = world(t);
    w.editor('.codex');
    assert.equal(w.check('editors'), undefined, 'no editor found');
  });
  await t.test('no editor at all', (t) => {
    assert.equal(world(t).check('editors')?.status, 'warn');
  });
});

test('the help says what doctor writes', (t) => {
  const w = world(t);
  const item = '.gemini/antigravity/knowledge/an-item';
  w.editor(item);
  w.write(`${item}/metadata.json`, { summary: 'x' });
  w.cli(['doctor']);
  assert.ok(fs.existsSync(path.join(w.home, '.knowledge-items/an-item')));
  const help = w.cli(['help']);
  assert.doesNotMatch(help, /doctor +Check your setup\. Read-only/);
  assert.match(help, /copies old Antigravity knowledge items/);
});

test('init looks for the RTK hook in the profile CLAUDE_CONFIG_DIR names', (t) => {
  const w = world(t);
  const hooks = { PreToolUse: [{ hooks: [{ command: 'rtk hook claude' }] }] };
  w.editor('.claude');
  w.editor('.claude-work');
  const work = path.join(w.home, '.claude-work');
  const plan = (env) => w.init(['--dry-run', '--ide', 'claude-code'], { env });

  // Only the default profile has it: the work profile still needs it.
  w.write('.claude/settings.json', { hooks });
  const missing = plan({ CLAUDE_CONFIG_DIR: work });
  assert.match(missing, /RTK: turn it on for Claude Code/);
  assert.ok(missing.includes(path.join(work, 'settings.json')), missing);
  assert.doesNotMatch(plan({}), /RTK: turn it on/);

  // Only the work profile has it.
  fs.rmSync(path.join(w.home, '.claude/settings.json'));
  w.write('.claude-work/settings.json', { hooks });
  assert.doesNotMatch(plan({ CLAUDE_CONFIG_DIR: work }), /RTK: turn it on/);
  assert.match(plan({}), /RTK: turn it on for Claude Code/);
});

test('init says when it copies no project files, and what to do', (t) => {
  const skipped = /not the top folder of a git repository/;
  const w = world(t);
  w.editor('.cursor');
  const app = w.project('app');
  fs.mkdirSync(path.join(app, 'src'));
  fs.mkdirSync(w.at('plain'));
  const plan = (cwd, ...args) => w.init(['--dry-run', ...args], { cwd });

  const inside = plan(path.join(app, 'src'));
  assert.match(inside, skipped);
  assert.ok(inside.includes(`run init again in ${app}.`), inside);
  const plain = plan(w.at('plain'));
  assert.match(plain, skipped);
  assert.match(plain, /run init again in the top folder of your project/);
  assert.match(plan(w.home), /Your home folder is not a project, so no/);

  assert.doesNotMatch(plan(app), skipped);
  assert.doesNotMatch(plan(w.home, '--no-project'), /no project files/);
});

test('the record names the install whose server runs, so that server keeps the files current', async (t) => {
  await t.test('npm, with no editor files to write', async (t) => {
    const w = world(t);
    w.editor('.claude');
    w.init(['--no-project']);
    assert.deepEqual(w.record().source, { kind: 'npm' });
    assert.equal(await w.refresh('npm'), 'up-to-date');
  });
  await t.test('a clone, with no editor files to write', async (t) => {
    const w = world(t);
    w.editor('.claude');
    w.init(['--no-project'], { from: 'clone' });
    const clone = { kind: 'clone', root: w.at('clone') };
    assert.deepEqual(w.record().source, clone);
    assert.equal(await w.refresh('clone'), 'up-to-date');
  });
  await t.test('npm, after the clone left the editors', async (t) => {
    const w = world(t);
    w.editor('.claude');
    w.init(['--no-project'], { from: 'clone' });
    const old = { source: { kind: 'clone', root: w.at('clone') } };
    fs.writeFileSync(w.recordFile, JSON.stringify({ ...w.record(), ...old }));
    w.write('.claude.json', { mcpServers: {} });
    w.init(['--no-project']);
    assert.deepEqual(w.record().source, { kind: 'npm' });
    assert.equal(await w.refresh('npm'), 'up-to-date');
  });
  await t.test('still the clone, while an editor starts it', async (t) => {
    const w = world(t);
    w.editor('.cursor');
    w.init(['--no-project'], { from: 'clone' });
    w.init(['--no-project']); // from npm: it never replaces a clone
    assert.equal(w.record().source.kind, 'clone');
    assert.equal(await w.refresh('clone'), 'up-to-date');
  });
  await t.test('still the clone, when a gateway may start it', (t) => {
    const w = world(t);
    w.editor('.cursor');
    w.init(['--behind-gateway', '--no-project'], { from: 'clone' });
    w.init(['--no-project']);
    assert.equal(w.record().source.kind, 'clone');
  });
  await t.test('npm, when the clone an editor names is gone', (t) => {
    const w = world(t);
    w.editor('.cursor');
    w.init(['--no-project'], { from: 'clone' });
    fs.rmSync(w.at('clone'), { recursive: true });
    w.init(['--no-project']);
    assert.deepEqual(w.record().source, { kind: 'npm' });
  });
});

test('a later init keeps the toolbox behind the gateway', async (t) => {
  await t.test('as the prompts-only entry shows, for older installs', (t) => {
    const w = world(t);
    w.editor('.claude');
    w.editor('.cursor');
    w.write('.claude.json', { mcpServers: { tls: prompts } });
    const said = w.init([], { cwd: w.project('two') });
    assert.deepEqual(w.servers('.cursor/mcp.json'), [], 'tools listed twice');
    assert.deepEqual(w.servers('.claude.json'), ['tls']);
    assert.match(said, /serves only the slash commands.*--no-behind-gateway/);
  });
  await t.test('as recorded, when no entry shows it', (t) => {
    const w = world(t);
    w.editor('.cursor');
    w.init(['--behind-gateway'], { cwd: w.project('one') });
    const said = w.init([], { cwd: w.project('two') });
    assert.deepEqual(w.servers('.cursor/mcp.json'), [], 'tools listed twice');
    assert.match(
      said,
      /behind your gateway, as you chose.*--no-behind-gateway/
    );
    // Doctor does not send the user back to init for it.
    const cursor = w.check('cursor-mcp');
    assert.match(cursor.title, /behind your gateway/);
    assert.equal(cursor.fix, undefined);
  });
  await t.test('until --no-behind-gateway', (t) => {
    const w = world(t);
    w.editor('.claude');
    w.editor('.cursor');
    w.init(['--behind-gateway']);
    const said = w.init(['--no-behind-gateway']);
    assert.deepEqual(w.servers('.cursor/mcp.json'), ['tls']);
    assert.match(said, /"tls" serves only the slash commands; delete/);
    // The prompts-only entry is still there, and the flag still counts.
    fs.rmSync(path.join(w.home, '.cursor/mcp.json'));
    w.init();
    assert.deepEqual(w.servers('.cursor/mcp.json'), ['tls']);
  });
  await t.test(
    'and not because plain init put prompts beside a gateway',
    (t) => {
      const w = world(t);
      const toolbox = JSON.stringify({ ...prompts, env: {} });
      const gate = { command: 'my-gate', env: { DOWNSTREAM_MCP: toolbox } };
      const mcpServers = { 'my-gate': gate, tls: prompts };
      w.editor('.claude');
      w.editor('.cursor');
      w.write('.claude.json', { mcpServers });
      w.init();
      assert.deepEqual(w.servers('.cursor/mcp.json'), ['tls']);
    }
  );
});

test('a later init keeps --no-rtk until --rtk', (t) => {
  const w = world(t);
  w.editor('.claude');
  w.init(['--no-rtk']);
  const said = w.init([], { cwd: w.project('two') });
  assert.equal(w.rtkCalls(), '', 'RTK was turned on');
  assert.match(said, /RTK is left alone, as you chose.*--rtk/);
  w.init(['--rtk']);
  assert.match(w.rtkCalls(), /init --global/);
  assert.doesNotMatch(w.init(), /RTK is left alone/);
});

test('a later init keeps the editors --ide named until --ide auto', (t) => {
  const w = world(t);
  for (const dir of ['.claude', '.cursor', '.gemini']) w.editor(dir);
  w.init(['--ide', 'claude-code']);
  const said = w.init([], { cwd: w.project('two') });
  assert.deepEqual(w.servers('.cursor/mcp.json'), [], 'Cursor was set up');
  assert.match(said, /Only claude-code, as you chose.*--ide auto/);
  for (const id of ['cursor-mcp', 'cursor-hooks'])
    assert.match(w.check(id).fix, /init --ide cursor$/);
  // Another one is added to them.
  w.init(['--ide', 'cursor']);
  assert.match(w.init(), /Only claude-code, cursor, as you chose/);
  assert.deepEqual(w.servers('.gemini/settings.json'), []);
  w.init(['--ide', 'auto']);
  assert.deepEqual(w.servers('.gemini/settings.json'), ['tls']);
  // Every editor was chosen, so naming one is about that run only.
  w.init(['--ide', 'cursor']);
  assert.doesNotMatch(w.init(), /as you chose/);
});

test('from a clone, --ide and --no-rtk are for that run only: install.sh passes both', (t) => {
  const w = world(t);
  w.editor('.claude');
  w.editor('.cursor');
  w.init(['--ide', 'claude-code', '--no-rtk'], { from: 'clone' });
  assert.doesNotMatch(w.init([], { from: 'clone' }), /as you chose/);
  assert.deepEqual(w.servers('.cursor/mcp.json'), ['tls']);
});

test('everything that writes the record keeps the choices', async (t) => {
  const w = world(t);
  w.editor('.cursor');
  w.init(['--behind-gateway', '--no-rtk', '--ide', 'cursor', '--no-project']);
  const choices = {
    behindGateway: { passesPrompts: false },
    rtk: false,
    editors: ['cursor'],
  };
  assert.deepEqual(w.record().choices, choices);

  // The refresh at server start; no packs, so that it has something to save.
  const old = JSON.stringify({ ...w.record(), packs: null });
  fs.writeFileSync(w.recordFile, old);
  await w.refresh('npm');
  assert.deepEqual(w.record().packs, ['developer'], 'nothing was saved');
  assert.deepEqual(w.record().choices, choices);

  // install.sh: its command generator, and init with the flags it passes.
  const commands = path.join(w.home, '.claude/commands/tls');
  w.node([
    path.join(repo, 'scripts/generate-ide-commands.mjs'),
    ...['--out', commands, '--server', 'x', '--packs', 'developer', '--record'],
  ]);
  assert.ok(fs.existsSync(path.join(commands, 'ask.md')));
  assert.deepEqual(w.record().choices, choices);
  w.init(['--ide', 'claude-code', '--no-rtk', '--no-project'], {
    from: 'clone',
  });
  assert.deepEqual(w.record().choices, choices);

  // A pack flag, which asks nothing and sets up nothing else.
  w.cli(['init', '--pm', '--no-project']);
  assert.deepEqual(w.record().packs, ['developer', 'pm']);
  assert.deepEqual(w.record().choices, choices);
});
