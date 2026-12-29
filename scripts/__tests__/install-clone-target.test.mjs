import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  copyClone,
  fakePrograms,
  npmLink,
  repoRoot,
  scratch,
} from './fixtures/scratch-clone.mjs';

// How install.sh finds and treats the clone it belongs to: through the
// commands `npm link` makes, with the clone's own package manager, and never
// as the project to link. Every program it starts is a stand-in here, so a
// full run installs nothing.
delete process.env.CLAUDE_CONFIG_DIR;

const PROGRAMS = ['pnpm', 'npm', 'yarn', 'gh', 'brew', 'rtk', 'curl'];

function run({ t, command, args, cwd, home, programs = PROGRAMS, failing }) {
  const fakes = fakePrograms(t, programs, failing);
  const result = spawnSync('bash', [command, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, PATH: fakes.PATH },
  });
  return {
    ...result,
    output: result.stdout + result.stderr,
    calls: fakes.calls(),
  };
}

test('lead-init from npm link finds the clone and registers its real path', (t) => {
  const home = scratch(t, 'home');
  const project = scratch(t, 'project');
  const leadInit = npmLink({
    clone: repoRoot,
    prefix: scratch(t, 'prefix'),
    name: 'lead-init',
    script: 'install.sh',
  });
  // The link itself is run, as a shell does with a command on the PATH.
  const result = run({
    t,
    command: leadInit,
    args: ['--link', project, '--ide', 'cursor', '--ide-only'],
    cwd: project,
    home,
  });
  assert.equal(result.status, 0, result.output);
  const file = path.join(home, '.cursor/mcp.json');
  assert.ok(fs.existsSync(file), result.output);
  const { mcpServers } = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(
    mcpServers.tls.args.includes(repoRoot),
    JSON.stringify(mcpServers.tls)
  );
});

test('--ide-only makes a missing surface index with pnpm, in the clone', (t) => {
  const clone = copyClone(scratch(t, 'clone'));
  fs.rmSync(path.join(clone, '.ai/agent-surfaces.json'));
  const project = scratch(t, 'project');
  const result = run({
    t,
    command: path.join(clone, 'install.sh'),
    args: ['--link', project, '--ide', 'none', '--ide-only'],
    cwd: project,
    home: scratch(t, 'home'),
  });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.calls, [`pnpm [${clone}] run generate:registry`]);
});

for (const lockfile of ['none', 'yarn.lock', 'package-lock.json']) {
  test(`the clone's packages are installed with pnpm (project lock file: ${lockfile})`, (t) => {
    const project = scratch(t, 'project');
    if (lockfile !== 'none') fs.writeFileSync(path.join(project, lockfile), '');
    const clone = copyClone(scratch(t, 'clone'));
    const result = run({
      t,
      command: path.join(clone, 'install.sh'),
      args: ['--link', project, '--ide', 'none'],
      cwd: project,
      home: scratch(t, 'home'),
    });
    assert.equal(result.status, 0, result.output);
    const inClone = result.calls.filter((c) => c.includes(`[${clone}]`));
    assert.deepEqual(
      inClone.map((c) => c.split(' ')[0]),
      ['pnpm', 'pnpm'],
      result.calls.join('\n')
    );
    assert.match(inClone[0], /install/);
    assert.match(inClone[1], /run mcp:build/);
  });
}

test('without pnpm, linking a project stops before anything changes', (t) => {
  const clone = copyClone(scratch(t, 'clone'));
  const project = scratch(t, 'project');
  const home = scratch(t, 'home');
  const fakes = fakePrograms(t, ['npm', 'gh', 'rtk']);
  // Only the system's own folders and node: no pnpm there.
  const node = scratch(t, 'node');
  fs.symlinkSync(process.execPath, path.join(node, 'node'));
  const PATH = [fakes.PATH.split(path.delimiter)[0], node, '/usr/bin', '/bin'];
  const result = spawnSync(
    'bash',
    [path.join(clone, 'install.sh'), '--link', project, '--ide', 'none'],
    {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, PATH: PATH.join(path.delimiter) },
    }
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /pnpm is not installed/);
  assert.deepEqual(fs.readdirSync(project), []);
  assert.deepEqual(fs.readdirSync(home), []);
});

/** Every file of `dir` with its bytes, to see that nothing changed. */
const snapshot = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.parentPath.includes('node_modules'))
    .map((e) => path.join(e.parentPath, e.name))
    .sort()
    .map((file) => [file, fs.readFileSync(file, 'utf8')]);

test('refuses the clone itself as the project to link, and changes nothing', (t) => {
  const clone = copyClone(scratch(t, 'clone'));
  const other = copyClone(scratch(t, 'other-clone'));
  for (const target of [clone, other]) {
    fs.writeFileSync(
      path.join(target, '.github/PULL_REQUEST_TEMPLATE.md'),
      'the template this repository uses itself\n'
    );
    const before = snapshot(target);
    const home = scratch(t, 'home');
    const result = run({
      t,
      command: path.join(clone, 'install.sh'),
      args: ['--link', '.', '--ide', 'none'],
      cwd: target,
      home,
    });
    assert.equal(result.status, 1, result.output);
    assert.match(result.stderr, /is a clone of the toolbox itself/);
    assert.match(result.stderr, /--ide-only/);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(snapshot(target), before);
    assert.deepEqual(fs.readdirSync(home), []);
  }
});

test('--ide-only still sets up the editors from inside the clone', (t) => {
  const clone = copyClone(scratch(t, 'clone'));
  const before = snapshot(clone);
  const home = scratch(t, 'home');
  const result = run({
    t,
    command: path.join(clone, 'install.sh'),
    args: ['--link', '.', '--ide', 'cursor', '--ide-only'],
    cwd: clone,
    home,
  });
  assert.equal(result.status, 0, result.output);
  assert.ok(fs.existsSync(path.join(home, '.cursor/mcp.json')));
  assert.deepEqual(snapshot(clone), before);
});

test('a project with its own install.sh and an older .ai link is not taken for a clone', (t) => {
  const clone = copyClone(scratch(t, 'clone'));
  const project = scratch(t, 'project');
  fs.writeFileSync(path.join(project, 'install.sh'), '# mine\n');
  fs.writeFileSync(path.join(project, 'package.json'), '{"name":"my-app"}');
  fs.symlinkSync(path.join(clone, '.ai'), path.join(project, '.ai'));
  const result = run({
    t,
    command: path.join(clone, 'install.sh'),
    args: ['--link', project, '--ide', 'none'],
    cwd: project,
    home: scratch(t, 'home'),
  });
  assert.equal(result.status, 0, result.output);
  assert.equal(
    fs.readlinkSync(path.join(project, 'AGENTS.md')),
    path.join(clone, '.ai/agents.md')
  );
});

test("keeps the project's own AGENTS.md link and says how to use the toolbox's", (t) => {
  const clone = copyClone(scratch(t, 'clone'));
  const project = scratch(t, 'project');
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), 'my rules\n');
  fs.symlinkSync('CLAUDE.md', path.join(project, 'AGENTS.md'));
  const result = run({
    t,
    command: path.join(clone, 'install.sh'),
    args: ['--link', project, '--ide', 'none'],
    cwd: project,
    home: scratch(t, 'home'),
  });
  assert.equal(result.status, 0, result.output);
  assert.equal(fs.readlinkSync(path.join(project, 'AGENTS.md')), 'CLAUDE.md');
  assert.match(
    result.stdout,
    /AGENTS\.md: it links to CLAUDE\.md, not into a toolbox clone/
  );
});

/** Links `project` from a copy of the clone, with stand-in programs. */
function linkProject(t, project) {
  const clone = copyClone(scratch(t, 'clone'));
  const result = run({
    t,
    command: path.join(clone, 'install.sh'),
    args: ['--link', project, '--ide', 'none'],
    cwd: project,
    home: scratch(t, 'home'),
  });
  assert.equal(result.status, 0, result.output);
  return { clone, ...result };
}
const TEMPLATE = '.github/PULL_REQUEST_TEMPLATE.md';
const ours = fs.readFileSync(
  path.join(repoRoot, 'templates/PULL_REQUEST_TEMPLATE.md'),
  'utf8'
);

for (const name of [TEMPLATE, '.github/pull_request_template.md']) {
  test(`keeps the project's own ${name} and says how to take the toolbox's`, (t) => {
    const project = scratch(t, 'project');
    fs.mkdirSync(path.join(project, '.github'));
    fs.writeFileSync(path.join(project, name), 'our own template\n');
    const { stdout, clone } = linkProject(t, project);
    assert.deepEqual(fs.readdirSync(path.join(project, '.github')), [
      path.basename(name),
    ]);
    assert.equal(
      fs.readFileSync(path.join(project, name), 'utf8'),
      'our own template\n'
    );
    assert.ok(stdout.includes(`${name}: the project's own, so it was kept`));
    assert.ok(
      stdout.includes(
        `cp "${clone}/templates/PULL_REQUEST_TEMPLATE.md" "${project}/${name}"`
      ),
      stdout
    );
  });
}

test("does not write through the project's own link to a template", (t) => {
  const project = scratch(t, 'project');
  fs.mkdirSync(path.join(project, '.github'));
  fs.writeFileSync(path.join(project, 'shared.md'), 'shared\n');
  fs.symlinkSync('../shared.md', path.join(project, TEMPLATE));
  const { stdout } = linkProject(t, project);
  assert.equal(fs.readlinkSync(path.join(project, TEMPLATE)), '../shared.md');
  assert.equal(
    fs.readFileSync(path.join(project, 'shared.md'), 'utf8'),
    'shared\n'
  );
  assert.match(stdout, /the project's own, so it was kept/);
});

test("copies the toolbox's template where there is none, over its own copy and over an older install's link", (t) => {
  const other = copyClone(scratch(t, 'other-clone'));
  const source = path.join(other, 'templates/PULL_REQUEST_TEMPLATE.md');
  const setUps = [
    () => {},
    (file) => fs.writeFileSync(file, ours),
    (file) => fs.symlinkSync(source, file),
  ];
  for (const setUp of setUps) {
    const project = scratch(t, 'project');
    fs.mkdirSync(path.join(project, '.github'));
    setUp(path.join(project, TEMPLATE));
    const { stdout } = linkProject(t, project);
    assert.ok(fs.lstatSync(path.join(project, TEMPLATE)).isFile());
    assert.equal(fs.readFileSync(path.join(project, TEMPLATE), 'utf8'), ours);
    assert.doesNotMatch(stdout, /the project's own/);
  }
});

for (const [ide, file, flags] of [
  ['cursor', '.cursor/mcp.json', []],
  ['claude-code', '.claude.json', ['--mcp-name', 'my-gate']],
]) {
  test(`--ide ${ide} registers this clone beside a server of a folder whose path starts with its own`, (t) => {
    const clone = copyClone(scratch(t, 'clone'));
    const home = scratch(t, 'home');
    const config = path.join(home, file);
    const install = () => {
      const result = run({
        t,
        command: path.join(clone, 'install.sh'),
        args: ['--link', '--ide', ide, '--ide-only', ...flags],
        cwd: home,
        home,
        // A claude CLI that fails, so the file itself is written.
        programs: [],
        failing: ['claude'],
      });
      assert.equal(result.status, 0, result.output);
      return JSON.parse(fs.readFileSync(config, 'utf8')).mcpServers;
    };
    const sibling = {
      command: 'node',
      args: [`${clone}-2/dist/mcp-server.mjs`],
    };
    fs.mkdirSync(path.dirname(config), { recursive: true });
    fs.writeFileSync(config, JSON.stringify({ mcpServers: { sibling } }));
    const servers = install();
    assert.deepEqual(servers.sibling, sibling);
    assert.ok(servers[flags[1] ?? 'tls']?.args.includes(clone));

    // Under any name, also inside a gateway's settings, it is there already.
    const gate = {
      command: 'my-gate',
      env: {
        DOWNSTREAM_MCP: JSON.stringify({ command: 'node', args: [clone] }),
      },
    };
    fs.writeFileSync(config, JSON.stringify({ mcpServers: { gate } }));
    assert.deepEqual(install(), { gate });
  });
}
