import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A scratch HOME must not reach the profile of the shell that runs the tests.
delete process.env.CLAUDE_CONFIG_DIR;

/**
 * Round-trip tests: install into a scratch HOME, then clean, then assert what
 * survived. This is the only thing that keeps install.sh and cleanup.sh in
 * sync as adapters are added — cleanup had silently fallen four adapters
 * behind before these existed.
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const installer = path.join(repoRoot, 'install.sh');
const cleaner = path.join(repoRoot, 'scripts/cleanup.sh');

function scratch(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Recreate the project-side artifacts a full install leaves behind. */
function seedProject(target) {
  execFileSync('bash', [
    path.join(repoRoot, 'scripts/link-project.sh'),
    target,
  ]);
  fs.symlinkSync(
    path.join(repoRoot, '.ai/agents.md'),
    path.join(target, 'AGENTS.md')
  );
  fs.mkdirSync(path.join(target, '.github'), { recursive: true });
  fs.copyFileSync(
    path.join(repoRoot, 'templates/PULL_REQUEST_TEMPLATE.md'),
    path.join(target, '.github/PULL_REQUEST_TEMPLATE.md')
  );
}

function runClean(target, home, extraArgs = []) {
  return execFileSync('bash', [cleaner, target, ...extraArgs], {
    env: { ...process.env, HOME: home },
    encoding: 'utf8',
  });
}

describe('cleanup.sh safety rails', () => {
  test('refuses to clean a home directory', () => {
    const home = scratch('tls-home-guard-');
    try {
      assert.throws(() =>
        execFileSync('bash', [cleaner, home], {
          env: { ...process.env, HOME: home },
          encoding: 'utf8',
          stdio: 'pipe',
        })
      );
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('refuses to clean the tech-lead-stack repo itself', () => {
    assert.throws(
      () =>
        execFileSync('bash', [cleaner, repoRoot], {
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      /./,
      'cleaning the stack repo would delete its own tracked files'
    );
  });
});

describe('cleanup.sh project scope', () => {
  test('removes every project artifact an install creates', () => {
    const target = scratch('tls-target-');
    const home = scratch('tls-home-');
    try {
      seedProject(target);
      runClean(target, home);
      assert.deepEqual(
        fs.readdirSync(target),
        [],
        'project directory should be empty after unlinking'
      );
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('removes AGENTS.md, which the old cleanup left dangling', () => {
    const target = scratch('tls-target-agents-');
    const home = scratch('tls-home-');
    try {
      seedProject(target);
      runClean(target, home);
      assert.ok(!fs.existsSync(path.join(target, 'AGENTS.md')));
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('keeps a locally modified template instead of destroying it', () => {
    const target = scratch('tls-target-mod-');
    const home = scratch('tls-home-');
    try {
      seedProject(target);
      const template = path.join(target, '.github/PULL_REQUEST_TEMPLATE.md');
      fs.appendFileSync(template, '\n## Team-specific section\n');

      runClean(target, home);

      assert.ok(fs.existsSync(template), 'an edited template must survive');
      assert.match(fs.readFileSync(template, 'utf8'), /Team-specific section/);
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('leaves a real directory that is not our symlink', () => {
    const target = scratch('tls-target-real-');
    const home = scratch('tls-home-');
    try {
      fs.mkdirSync(path.join(target, '.ai'));
      fs.writeFileSync(path.join(target, '.ai/mine.md'), 'local content');

      const out = runClean(target, home);

      assert.match(out, /keeping \.ai \(a real folder, not our symlink\)/);

      assert.ok(
        fs.existsSync(path.join(target, '.ai/mine.md')),
        'real .ai must survive'
      );
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('does not touch machine-wide state by default', () => {
    const target = scratch('tls-target-global-');
    const home = scratch('tls-home-global-');
    try {
      execFileSync(
        'bash',
        [installer, '--link', target, '--ide', 'claude-code', '--ide-only'],
        { env: { ...process.env, HOME: home }, encoding: 'utf8' }
      );
      const servers = () =>
        JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'))
          .mcpServers;
      const before = servers();
      assert.ok(before.tls, 'the install registered "tls"');

      seedProject(target);
      runClean(target, home);

      assert.deepEqual(
        servers(),
        before,
        'a project-only clean must leave the global install serving other projects'
      );
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('cleanup.sh --global', () => {
  test('previews without deleting unless --apply is given', () => {
    const target = scratch('tls-target-dry-');
    const home = scratch('tls-home-dry-');
    try {
      execFileSync(
        'bash',
        [installer, '--link', target, '--ide', 'claude-code', '--ide-only'],
        { env: { ...process.env, HOME: home }, encoding: 'utf8' }
      );
      const configPath = path.join(home, '.claude.json');
      const before = fs.readFileSync(configPath, 'utf8');

      const out = runClean(target, home, ['--global']);

      assert.match(out, /Would remove/);
      assert.equal(
        fs.readFileSync(configPath, 'utf8'),
        before,
        'dry run changed the editor config'
      );
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('--apply removes our state and nothing else', () => {
    const target = scratch('tls-target-apply-');
    const home = scratch('tls-home-apply-');
    try {
      execFileSync(
        'bash',
        [installer, '--link', target, '--ide', 'claude-code', '--ide-only'],
        { env: { ...process.env, HOME: home }, encoding: 'utf8' }
      );

      // Seed unrelated state that must survive.
      const configPath = path.join(home, '.claude.json');
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      config.mcpServers['someone-elses'] = {
        command: 'node',
        args: ['/opt/other.js'],
      };
      config.oauthAccount = { keepMe: true };
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

      runClean(target, home, ['--global', '--apply']);

      const after = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      assert.ok(
        !fs.existsSync(path.join(home, '.claude/commands/tls')),
        'commands remain'
      );
      assert.ok(!after.mcpServers.tls, 'our MCP entry remains');
      assert.ok(
        after.mcpServers['someone-elses'],
        'an unrelated MCP server was destroyed'
      );
      assert.ok(after.oauthAccount?.keepMe, 'account state was destroyed');
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('leaves a gateway that fronts the checkout exactly as it is, and says what to delete', () => {
    const target = scratch('tls-target-gateway-');
    const home = scratch('tls-home-gateway-');
    try {
      const configPath = path.join(home, '.claude.json');
      const downstream = JSON.stringify({
        command: 'node',
        args: [path.join(repoRoot, 'dist/mcp-server.mjs')],
      });
      fs.writeFileSync(
        configPath,
        JSON.stringify({
          mcpServers: {
            'slm-gate': {
              command: 'slm-gate',
              args: ['mcp'],
              env: {
                OLLAMA_MODEL: 'qwen',
                TLS_ADAPTER: 'on',
                DOWNSTREAM_MCP: downstream,
              },
            },
          },
        })
      );
      fs.chmodSync(configPath, 0o600);
      const before = fs.readFileSync(configPath, 'utf8');

      const out = runClean(target, home, ['--global', '--apply']);

      assert.equal(fs.readFileSync(configPath, 'utf8'), before);
      assert.match(out, /delete DOWNSTREAM_MCP from it by hand/);
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('keeps a gateway whose other settings also name the checkout, and says Kept', () => {
    const target = scratch('tls-target-mixed-');
    const home = scratch('tls-home-mixed-');
    try {
      const configPath = path.join(home, '.claude.json');
      const downstream = JSON.stringify({
        command: 'node',
        args: [path.join(repoRoot, 'dist/mcp-server.mjs')],
      });
      fs.writeFileSync(
        configPath,
        JSON.stringify({
          mcpServers: {
            'my-gate': {
              command: 'my-gate',
              env: {
                DOWNSTREAM_MCP: downstream,
                CACHE_DIR: path.join(repoRoot, '.cache'),
              },
            },
          },
        })
      );
      const before = fs.readFileSync(configPath, 'utf8');

      const out = runClean(target, home, ['--global', '--apply']);

      assert.equal(fs.readFileSync(configPath, 'utf8'), before);
      assert.match(out, /Kept: .*my-gate \(a gateway, left as is/);
      assert.doesNotMatch(out, /Removed: .*my-gate/);
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('installs Continue as a list item and removes only that item', () => {
    const target = scratch('tls-target-continue-');
    const home = scratch('tls-home-continue-');
    try {
      const configPath = path.join(home, '.continue/config.yaml');
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(
        configPath,
        '# keep this comment\nmodels: []\nmcpServers:\n  - name: sqlite\n    command: npx\n'
      );
      execFileSync(
        'bash',
        [installer, '--link', target, '--ide', 'continue', '--ide-only'],
        { env: { ...process.env, HOME: home }, encoding: 'utf8' }
      );
      assert.match(fs.readFileSync(configPath, 'utf8'), /- name: tls/);

      runClean(target, home, ['--global', '--apply']);

      const after = fs.readFileSync(configPath, 'utf8');
      assert.doesNotMatch(after, /- name: tls/, 'our Continue entry remains');
      assert.match(
        after,
        /- name: sqlite/,
        "the user's own server was removed"
      );
      assert.match(after, /# keep this comment/, "the user's comment was lost");
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('leaves an unrelated shell rc file untouched', () => {
    const target = scratch('tls-target-rc-');
    const home = scratch('tls-home-rc-');
    try {
      const rc = path.join(home, '.zshrc');
      fs.writeFileSync(rc, 'export EDITOR=vim\nalias ll="ls -la"\n');

      runClean(target, home, ['--global', '--apply']);

      assert.equal(
        fs.readFileSync(rc, 'utf8'),
        'export EDITOR=vim\nalias ll="ls -la"\n',
        'an rc file with no tech-lead-stack alias must be byte-identical afterwards'
      );
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
