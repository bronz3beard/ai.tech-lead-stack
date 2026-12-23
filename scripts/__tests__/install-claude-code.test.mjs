import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A scratch HOME must not reach the profile of the shell that runs the tests.
delete process.env.CLAUDE_CONFIG_DIR;

/**
 * Exercises install.sh --ide claude-code against a scratch HOME.
 *
 * With --mcp-name, install.sh writes slash command files that call tools
 * through that name (a proxy set up by hand); the first suite covers that.
 * Without it, `tech-lead-stack init` sets Claude Code up; the second suite.
 *
 * Everything the Claude Code adapter writes is global (~/.claude/...), so the
 * only way to test it safely is to move HOME. --ide-only keeps the run cheap:
 * no dependency installs, no gh auth wait, no writes inside the target project.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const installer = path.join(repoRoot, 'install.sh');

let scratchHome;
let targetDir;

function runInstaller(extraArgs = [], env = {}) {
  return execFileSync(
    'bash',
    [installer, '--link', targetDir, '--ide', 'claude-code', '--ide-only', '--mcp-name', 'my-gate', ...extraArgs],
    { env: { ...process.env, HOME: scratchHome, ...env }, encoding: 'utf8' },
  );
}

const commandsDir = () => path.join(scratchHome, '.claude/commands/tls');
const listCommands = () =>
  fs.readdirSync(commandsDir()).filter((f) => f.endsWith('.md'));

describe('install.sh --ide claude-code --mcp-name (command files)', () => {
  before(() => {
    scratchHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-home-'));
    targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-target-'));
    runInstaller();
  });

  after(() => {
    fs.rmSync(scratchHome, { recursive: true, force: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
  });

  test('generates slash commands under the tls namespace', () => {
    const commands = listCommands();
    assert.ok(commands.length > 0, 'expected at least one generated command');
    assert.ok(commands.includes('ask.md'));
  });

  test('writes nothing into the target project', () => {
    const entries = fs.readdirSync(targetDir);
    assert.deepEqual(entries, [], `target dir was modified: ${entries.join(', ')}`);
  });

  test('registers the MCP server with an expanded source path', () => {
    const config = JSON.parse(
      fs.readFileSync(path.join(scratchHome, '.claude.json'), 'utf8'),
    );
    const server = config.mcpServers['my-gate'];
    assert.ok(server, 'expected a my-gate MCP server entry');
    assert.ok(
      server.args.includes(repoRoot),
      `expected the real repo path in args, got: ${JSON.stringify(server.args)}`,
    );
    assert.ok(
      !server.args.some((a) => a.includes('$SOURCE_DIR')),
      'SOURCE_DIR must be expanded, not passed literally',
    );
  });

  test('gives every command parseable frontmatter and an $ARGUMENTS slot', () => {
    for (const file of listCommands()) {
      const body = fs.readFileSync(path.join(commandsDir(), file), 'utf8');
      assert.ok(body.startsWith('---\n'), `${file} has no frontmatter`);

      const end = body.indexOf('\n---\n', 3);
      assert.ok(end > 0, `${file} has an unterminated frontmatter block`);

      const frontmatter = body.slice(4, end);
      assert.match(frontmatter, /^description: ".+"$/m, `${file} description is unquoted or empty`);
      assert.ok(body.includes('$ARGUMENTS'), `${file} is missing $ARGUMENTS`);
    }
  });

  test('resolves tool names instead of leaving the client-prefix hedge', () => {
    for (const file of listCommands()) {
      const body = fs.readFileSync(path.join(commandsDir(), file), 'utf8');
      assert.ok(
        !body.includes('depending on client prefixing'),
        `${file} still carries the unresolved prefix hedge`,
      );
    }
  });

  test('carries the generated launcher, with the tool name this install registers', () => {
    // Launchers hold no skill text: the command loads the skill through MCP.
    const body = fs.readFileSync(path.join(commandsDir(), 'ask.md'), 'utf8');
    assert.ok(body.includes('Load the skill `ask` with the `mcp__my-gate__get_skills` tool'));
    assert.ok(body.includes('skillName: "ask"'));
    assert.ok(!body.includes('READ-ONLY ADVISORY ORACLE'), 'the command carries skill text');
  });

  test('is idempotent across repeated runs', () => {
    const before = listCommands();
    const config = fs.readFileSync(path.join(scratchHome, '.claude.json'), 'utf8');

    runInstaller();

    assert.deepEqual(listCommands(), before, 'command set changed on re-run');
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(scratchHome, '.claude.json'), 'utf8'))
        .mcpServers['my-gate'].args.join(' '),
      JSON.parse(config).mcpServers['my-gate'].args.join(' '),
      'MCP registration changed on re-run',
    );
  });

  test('records this clone so the MCP server can keep the commands current', () => {
    const record = JSON.parse(
      fs.readFileSync(path.join(scratchHome, '.tech-lead-stack/installed.json'), 'utf8'),
    );
    assert.deepEqual(record.source, { kind: 'clone', root: fs.realpathSync(repoRoot) });
    assert.ok(record.version, 'the writer version is recorded');
    assert.equal(record.surfaces.length, 1);
    const [surface] = record.surfaces;
    assert.equal(surface.id, 'claude-code-commands');
    assert.equal(surface.server, 'my-gate');
    assert.deepEqual(
      surface.files.map((f) => path.basename(f)).sort(),
      listCommands().sort(),
    );
  });

  test('a re-run backs up an edited command instead of losing it', () => {
    const ask = path.join(commandsDir(), 'ask.md');
    fs.writeFileSync(ask, 'my own version');

    runInstaller();

    assert.ok(
      fs.readFileSync(ask, 'utf8').includes('skillName: "ask"'),
      'the generated command is back in place',
    );
    const backups = path.join(scratchHome, '.tech-lead-stack/backup');
    const [run] = fs.readdirSync(backups);
    assert.equal(
      fs.readFileSync(path.join(backups, run, '.claude/commands/tls/ask.md'), 'utf8'),
      'my own version',
    );
  });

  // Each run gets its own HOME: packs add up on one computer.
  function commandsWith(...flags) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-home-packs-'));
    try {
      const run = spawnSync(
        'bash',
        [installer, '--link', targetDir, '--ide', 'claude-code', '--ide-only', '--mcp-name', 'my-gate', ...flags],
        { env: { ...process.env, HOME: home }, encoding: 'utf8' },
      );
      assert.equal(run.status, 0, `${flags.join(' ')} not recognised: ${run.stdout}${run.stderr}`);
      const names = fs.readdirSync(path.join(home, '.claude/commands/tls'));
      return { names, stderr: run.stderr };
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
  const ofPack = (names) => ({
    pm: names.some((f) => f.startsWith('pm-')),
    hr: names.some((f) => f.startsWith('hr-')),
    design: names.includes('ui-spec-generator.md'),
  });

  test('installs the Developer pack only by default', () => {
    const { names } = commandsWith();
    assert.ok(names.includes('ask.md'));
    assert.deepEqual(ofPack(names), { pm: false, hr: false, design: false });
  });

  test('--pm and --design add their packs', () => {
    assert.deepEqual(ofPack(commandsWith('--pm').names), { pm: true, hr: false, design: false });
    assert.deepEqual(ofPack(commandsWith('--design', '--hr').names), { pm: false, hr: true, design: true });
  });

  test('--domains is read as packs for one release, with a notice on stderr', () => {
    const { names, stderr } = commandsWith('--domains', 'eng,pm');
    assert.deepEqual(ofPack(names), { pm: true, hr: false, design: false });
    assert.match(stderr, /--domains is replaced by --design, --pm and --hr/);
  });

  test('--mcp-name changes both the registration and the generated tool calls', () => {
    const altHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-home-alt-'));
    try {
      execFileSync(
        'bash',
        [installer, '--link', targetDir, '--ide', 'claude-code', '--ide-only', '--mcp-name', 'slm-gate'],
        { env: { ...process.env, HOME: altHome }, encoding: 'utf8' },
      );

      const config = JSON.parse(fs.readFileSync(path.join(altHome, '.claude.json'), 'utf8'));
      assert.ok(config.mcpServers['slm-gate'], 'expected registration under the custom name');

      const body = fs.readFileSync(path.join(altHome, '.claude/commands/tls/ask.md'), 'utf8');
      assert.ok(body.includes('mcp__slm-gate__get_skill'));
      assert.ok(!body.includes('mcp__my-gate__get_skill'));
    } finally {
      fs.rmSync(altHome, { recursive: true, force: true });
    }
  });

  test('--ide cursor does not configure Claude Code or Continue', () => {
    const cursorHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-home-cursor-'));
    try {
      execFileSync(
        'bash',
        [installer, '--link', targetDir, '--ide', 'cursor', '--ide-only'],
        { env: { ...process.env, HOME: cursorHome }, encoding: 'utf8' },
      );
      assert.ok(
        !fs.existsSync(path.join(cursorHome, '.claude')),
        '--ide cursor must not write Claude Code config',
      );
      assert.ok(
        !fs.existsSync(path.join(cursorHome, '.continue')),
        '--ide cursor must not write Continue config',
      );
    } finally {
      fs.rmSync(cursorHome, { recursive: true, force: true });
    }
  });

  test('--ide none writes nothing at all', () => {
    const noneHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-home-none-'));
    try {
      execFileSync(
        'bash',
        [installer, '--link', targetDir, '--ide', 'none', '--ide-only'],
        { env: { ...process.env, HOME: noneHome }, encoding: 'utf8' },
      );
      assert.deepEqual(fs.readdirSync(noneHome), []);
    } finally {
      fs.rmSync(noneHome, { recursive: true, force: true });
    }
  });

  test('rejects an unknown domain', () => {
    assert.throws(
      () =>
        execFileSync(
          'bash',
          [installer, '--link', targetDir, '--ide', 'claude-code', '--ide-only', '--domains', 'marketing'],
          { env: { ...process.env, HOME: scratchHome }, encoding: 'utf8', stdio: 'pipe' },
        ),
      /./,
      'expected a non-zero exit for an unknown domain',
    );
  });
});

describe('install.sh --ide claude-code (set up by init)', () => {
  const cloneServer = {
    command: 'node',
    args: [path.join(repoRoot, 'packages/core/dist/mcp-server.mjs')],
  };
  const promptsOnly = (spec) => ({ ...spec, env: { ...spec.env, TLS_SERVE: 'prompts' } });

  function installInto(config, flags = []) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-home-init-'));
    if (config) fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(config));
    execFileSync(
      'bash',
      [installer, '--link', targetDir, '--ide', 'claude-code', '--ide-only', ...flags],
      { env: { ...process.env, HOME: home }, encoding: 'utf8' },
    );
    const servers = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers;
    return { home, servers };
  }

  before(() => {
    targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-target-'));
  });
  after(() => fs.rmSync(targetDir, { recursive: true, force: true }));

  test('registers "tls" from this clone and writes no command files: its prompts are the commands', () => {
    const { home, servers } = installInto(null);
    try {
      assert.deepEqual(servers, { tls: cloneServer });
      assert.ok(!fs.existsSync(path.join(home, '.claude/commands/tls')));
      assert.deepEqual(fs.readdirSync(targetDir), [], 'target dir was modified');
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('hands its pack flags to init, which records them', () => {
    const { home } = installInto(null, ['--pm', '--hr']);
    try {
      const record = JSON.parse(fs.readFileSync(path.join(home, '.tech-lead-stack/installed.json'), 'utf8'));
      assert.deepEqual(record.packs, ['developer', 'pm', 'hr']);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test("leaves a gateway's npm toolbox as it is and adds the prompts entry beside it", () => {
    const downstream = { command: 'npx', args: ['-y', 'tech-lead-stack@latest'], env: {} };
    const gateway = {
      command: 'node',
      args: ['/elsewhere/index.js'],
      env: { TLS_ADAPTER: 'on', DOWNSTREAM_MCP: JSON.stringify(downstream) },
    };
    const { home, servers } = installInto({ mcpServers: { 'slm-gate': gateway } });
    try {
      // tls never edits a gateway (D-15); the prompts entry starts what it starts.
      assert.deepEqual(servers['slm-gate'], gateway);
      assert.deepEqual(servers.tls, promptsOnly(downstream));
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('does not duplicate a gate that already reaches this repo via env', () => {
    // A gate such as slm-gate points at the stack through DOWNSTREAM_MCP in its
    // env rather than in args. A second tools server would duplicate every
    // tool; the only addition is a prompts-only "tls" entry, which lists none.
    const downstream = { command: 'node', args: [`${repoRoot}/dist/mcp-server.mjs`] };
    const { home, servers } = installInto({
      mcpServers: {
        'slm-gate': {
          command: 'node',
          args: ['/elsewhere/index.js'],
          env: { DOWNSTREAM_MCP: JSON.stringify(downstream) },
        },
      },
    });
    try {
      assert.deepEqual(Object.keys(servers).sort(), ['slm-gate', 'tls']);
      assert.deepEqual(servers.tls, promptsOnly(downstream));
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('still registers when an unrelated MCP server is present', () => {
    const other = { command: 'node', args: ['/opt/other.js'] };
    const { home, servers } = installInto({ mcpServers: { 'something-else': other } });
    try {
      assert.deepEqual(servers, { 'something-else': other, tls: cloneServer });
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
