import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  copyClone,
  npmLink,
  scratch as tmp,
} from './fixtures/scratch-clone.mjs';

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
        !fs.existsSync(path.join(home, '.tech-lead-stack/installed.json')),
        'the install record remains'
      );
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

/** Cleans `project` with a temporary home and returns what was printed. */
function clean(t, project, { args = [], home = tmp(t, 'home'), script } = {}) {
  return execFileSync('bash', [script ?? cleaner, project, ...args], {
    env: { ...process.env, HOME: home },
    encoding: 'utf8',
  });
}
const isLink = (file) =>
  Boolean(fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink());

describe('cleanup.sh and links it did not make', () => {
  test("keeps a project's own links that have a toolbox name", (t) => {
    const project = tmp(t, 'project');
    const elsewhere = tmp(t, 'elsewhere');
    fs.mkdirSync(path.join(project, '.github'));
    fs.writeFileSync(path.join(project, 'CLAUDE.md'), 'my rules\n');
    const mine = {
      'AGENTS.md': 'CLAUDE.md',
      '.ai': elsewhere,
      '.agents': '../no-such-folder/.agents',
      'rtk.json': path.join(elsewhere, 'rtk.json'),
      '.github/PULL_REQUEST_TEMPLATE.md': '../CLAUDE.md',
    };
    for (const [name, to] of Object.entries(mine))
      fs.symlinkSync(to, path.join(project, name));

    const out = clean(t, project);

    for (const [name, to] of Object.entries(mine))
      assert.equal(fs.readlinkSync(path.join(project, name)), to, out);
    assert.match(
      out,
      /AGENTS\.md \(a link to CLAUDE\.md, not into a toolbox\)/
    );
    // What to do about each: nothing if it is yours, else how to delete it.
    assert.match(
      out,
      new RegExp(`if it is not yours, rm "${project}/AGENTS\\.md"`)
    );
    assert.match(out, /\.agents .*points nowhere/);
    assert.doesNotMatch(out, /🗑️ {2}Removed:/);
  });

  test("keeps a link to a file of the user's that itself leads to the toolbox", (t) => {
    const project = tmp(t, 'project');
    fs.symlinkSync(
      path.join(repoRoot, '.ai/agents.md'),
      path.join(project, 'CLAUDE.md')
    );
    fs.symlinkSync('CLAUDE.md', path.join(project, 'AGENTS.md'));
    clean(t, project);
    assert.ok(isLink(path.join(project, 'AGENTS.md')));
  });

  test('keeps own links in a project that lies inside a toolbox clone', (t) => {
    const project = path.join(copyClone(tmp(t, 'clone')), 'sandbox');
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, 'CLAUDE.md'), 'my rules\n');
    fs.symlinkSync('CLAUDE.md', path.join(project, 'AGENTS.md'));
    clean(t, project);
    assert.ok(isLink(path.join(project, 'AGENTS.md')));
  });

  test('removes relative, dangling and older links into this clone', (t) => {
    const project = tmp(t, 'project');
    const root = fs.realpathSync(repoRoot);
    fs.mkdirSync(path.join(project, '.ai'));
    fs.symlinkSync(
      path.relative(project, path.join(root, '.agents')),
      path.join(project, '.agents')
    );
    // A file this clone no longer has (an older or newer version did).
    fs.symlinkSync(
      path.join(root, '.ai/no-longer-there.md'),
      path.join(project, 'AGENTS.md')
    );
    fs.symlinkSync(
      path.join(root, '.ai/hooks'),
      path.join(project, '.ai/hooks')
    );
    clean(t, project);
    assert.deepEqual(fs.readdirSync(project), []);
  });

  test('removes the links another clone made, also through a linked folder', (t) => {
    const other = copyClone(tmp(t, 'other-clone'));
    const alias = path.join(tmp(t, 'alias'), 'tls');
    fs.symlinkSync(other, alias);
    const project = tmp(t, 'project');
    fs.symlinkSync(path.join(other, '.ai'), path.join(project, '.ai'));
    fs.symlinkSync(path.join(alias, '.agents'), path.join(project, '.agents'));
    // Leads through the .ai link that is removed before it.
    fs.symlinkSync('.ai/agents.md', path.join(project, 'AGENTS.md'));
    clean(t, project);
    assert.deepEqual(fs.readdirSync(project), []);
    assert.ok(fs.existsSync(path.join(other, '.ai/agents.md')));
  });

  test('keeps the links of a clone that is gone, and says how to delete them', (t) => {
    const other = copyClone(tmp(t, 'other-clone'));
    const project = tmp(t, 'project');
    fs.symlinkSync(path.join(other, '.agents'), path.join(project, '.agents'));
    fs.renameSync(other, `${other}-moved`);
    t.after(() =>
      fs.rmSync(`${other}-moved`, { recursive: true, force: true })
    );
    const out = clean(t, project);
    assert.ok(isLink(path.join(project, '.agents')));
    assert.match(out, /moved or deleted/);
    assert.match(out, new RegExp(`rm "${project}/\\.agents"`));
  });

  test('leaves .rtk alone: rtk init makes it, not the installer', (t) => {
    const folder = tmp(t, 'project');
    fs.mkdirSync(path.join(folder, '.rtk'));
    const linked = tmp(t, 'project');
    fs.symlinkSync(path.join(repoRoot, '.rtk'), path.join(linked, '.rtk'));
    for (const project of [folder, linked]) {
      const out = clean(t, project);
      assert.ok(fs.existsSync(path.join(project, '.rtk')), out);
      assert.match(out, /\.rtk \(made by rtk init/);
    }
  });
});

describe('cleanup.sh finds its clone', () => {
  test('lead-clean from npm link unlinks a project', (t) => {
    const project = tmp(t, 'project');
    seedProject(project);
    const script = npmLink({
      clone: fs.realpathSync(repoRoot),
      prefix: tmp(t, 'prefix'),
      name: 'lead-clean',
      script: 'scripts/cleanup.sh',
    });
    clean(t, project, { script });
    assert.deepEqual(fs.readdirSync(project), []);
  });

  test('stops with an error when it cannot read what to remove', (t) => {
    const clone = copyClone(tmp(t, 'clone'));
    fs.rmSync(path.join(clone, 'packages/core/src/install/targets.mjs'));
    const project = tmp(t, 'project');
    assert.throws(
      () =>
        clean(t, project, { script: path.join(clone, 'scripts/cleanup.sh') }),
      { status: 1 }
    );
  });
});

describe('cleanup.sh --global and what belongs to this clone', () => {
  const recordFile = (home) =>
    path.join(home, '.tech-lead-stack/installed.json');
  const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
  const root = fs.realpathSync(repoRoot);

  /** A home whose record lists `files` ({ path: text }), written to disk. */
  function homeWith(t, { source, files = {}, surfaces = [] }) {
    const home = tmp(t, 'home');
    const written = Object.entries(files).map(([name, text]) => {
      const file = path.resolve(home, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return [file, hash(text)];
    });
    fs.mkdirSync(path.dirname(recordFile(home)), { recursive: true });
    fs.writeFileSync(
      recordFile(home),
      JSON.stringify({
        version: '3.0.0',
        source,
        surfaces,
        packs: ['developer'],
        files: Object.fromEntries(written),
      })
    );
    return home;
  }
  const applied = (t, home) =>
    clean(t, tmp(t, 'project'), { args: ['--global', '--apply'], home });

  test("removes this clone's install record and every file it lists in the home folder", (t) => {
    const home = homeWith(t, {
      source: { kind: 'clone', root },
      files: {
        '.claude/commands/tls/ask.md': 'ask',
        '.cursor/skills/gone/SKILL.md': 'a stub of an older version',
        '.continue/prompts/ask.prompt': 'copied by init',
      },
    });
    const note = path.join(path.dirname(recordFile(home)), 'upgrade-note.json');
    fs.writeFileSync(note, '{}');
    fs.writeFileSync(path.join(home, '.continue/prompts/mine.prompt'), 'mine');

    const preview = clean(t, tmp(t, 'project'), { args: ['--global'], home });
    assert.match(preview, /Would remove: Install record/);
    assert.ok(fs.existsSync(recordFile(home)));

    applied(t, home);
    assert.ok(!fs.existsSync(recordFile(home)), 'installed.json is left');
    assert.ok(!fs.existsSync(note), 'upgrade-note.json is left');
    assert.ok(!fs.existsSync(path.join(home, '.claude/commands/tls')));
    assert.deepEqual(fs.readdirSync(path.join(home, '.cursor/skills')), []);
    assert.deepEqual(fs.readdirSync(path.join(home, '.continue/prompts')), [
      'mine.prompt',
    ]);
  });

  for (const source of [
    { kind: 'npm' },
    { kind: 'clone', root: '/another/clone' },
    null,
  ]) {
    test(`keeps the record and files of another install (${JSON.stringify(source)})`, (t) => {
      const home = homeWith(t, {
        source,
        files: { '.claude/commands/tls/ask.md': 'ask' },
      });
      const before = fs.readFileSync(recordFile(home), 'utf8');
      const out = applied(t, home);
      assert.equal(fs.readFileSync(recordFile(home), 'utf8'), before);
      assert.ok(fs.existsSync(path.join(home, '.claude/commands/tls/ask.md')));
      assert.match(out, /Kept: Install record/);
    });
  }

  test('keeps a record of the files init copied into projects, and names the command that removes them', (t) => {
    const other = tmp(t, 'other-project');
    const launcher = path.join(other, '.agents/workflows/ask.md');
    const home = homeWith(t, {
      source: { kind: 'clone', root },
      files: { '.claude/commands/tls/ask.md': 'ask', [launcher]: 'launcher' },
      surfaces: [
        { id: 'claude-code-commands', server: 'x', files: [] },
        { id: 'project-workflows', projects: [other], files: [launcher] },
      ],
    });
    const out = applied(t, home);
    assert.ok(fs.existsSync(launcher), 'a file of another project was removed');
    const record = JSON.parse(fs.readFileSync(recordFile(home), 'utf8'));
    assert.deepEqual(Object.keys(record.files), [launcher]);
    assert.deepEqual(
      record.surfaces.map((s) => s.id),
      ['project-workflows']
    );
    assert.match(out, /mcp-server\.mjs" uninstall --apply/);
  });

  test("leaves a server of a clone whose path only starts with this clone's", (t) => {
    const home = tmp(t, 'home');
    const file = path.join(home, '.cursor/mcp.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const sibling = {
      command: 'node',
      args: [`${root}-2/dist/mcp-server.mjs`],
    };
    const ours = {
      command: 'npm',
      args: ['--prefix', root, 'run', 'mcp:start'],
    };
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { sibling, ours } }));
    applied(t, home);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers, {
      sibling,
    });
  });

  test('saves the file as it was just before the edit, and keeps older backups', (t) => {
    const home = tmp(t, 'home');
    const file = path.join(home, '.cursor/mcp.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const now = JSON.stringify({
      mcpServers: { tls: { command: 'node', args: [`${root}/x.mjs`] } },
    });
    fs.writeFileSync(file, now, { mode: 0o600 });
    fs.writeFileSync(`${file}.bak`, 'an older state');
    fs.writeFileSync(`${file}.bak.1`, 'a still older state');
    const out = applied(t, home);
    assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), now);
    assert.equal(
      fs.readFileSync(`${file}.bak.1`, 'utf8'),
      'a still older state'
    );
    assert.equal(fs.readFileSync(`${file}.bak.2`, 'utf8'), 'an older state');
    assert.equal(fs.statSync(`${file}.bak`).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers, {});
    assert.match(out, /Removed: Cursor MCP registration/);
  });

  test('does not edit a file it cannot back up, and says so', (t) => {
    const home = tmp(t, 'home');
    const file = path.join(home, '.cursor/mcp.json');
    fs.mkdirSync(`${file}.bak`, { recursive: true });
    const now = JSON.stringify({
      mcpServers: { tls: { command: 'node', args: [`${root}/x.mjs`] } },
    });
    fs.writeFileSync(file, now);
    const out = applied(t, home);
    assert.equal(fs.readFileSync(file, 'utf8'), now);
    assert.match(out, /Kept: Cursor MCP registration — not changed/);
  });

  test('--dry-run wins over --apply, in any order', (t) => {
    const home = homeWith(t, { source: { kind: 'clone', root } });
    clean(t, tmp(t, 'project'), {
      args: ['--global', '--dry-run', '--apply'],
      home,
    });
    assert.ok(fs.existsSync(recordFile(home)));
  });
});
