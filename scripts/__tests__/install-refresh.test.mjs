import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tsImport } from 'tsx/esm/api';

import {
  hashOf,
  loadManifest,
  saveManifest,
} from '../../packages/core/src/install/copies.mjs';
import { installSurfaces } from '../../packages/core/src/install/reconcile.mjs';
import {
  adoptLegacy,
  refreshInstalledSurfaces,
} from '../../packages/core/src/install/refresh.mjs';

// Fixture: the Continue surface copies <root>/.agents/workflows/*.md to
// <home>/.continue/prompts/*.prompt. The root has no .git, so it is "npm".
let root;
let home;
let recordFile;
let lockFile;
let logged;

const workflow = (name) =>
  path.join(root, '.agents', 'workflows', `${name}.md`);
const prompt = (name) =>
  path.join(home, '.continue', 'prompts', `${name}.prompt`);

async function installAt(version) {
  const empty = await loadManifest(recordFile);
  const { record } = await installSurfaces({
    record: empty,
    surfaces: [{ id: 'continue-prompts' }],
    root,
    home,
  });
  await saveManifest({ ...record, version }, recordFile);
}

const refresh = (extra = {}) =>
  refreshInstalledSurfaces({
    root,
    version: '2.2.0',
    env: {},
    home,
    recordFile,
    lockFile,
    log: (line) => logged.push(line),
    ...extra,
  });

beforeEach(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-refresh-'));
  root = path.join(base, 'pkg');
  home = path.join(base, 'home');
  recordFile = path.join(home, '.tech-lead-stack', 'installed.json');
  lockFile = path.join(home, '.tech-lead-stack', 'refresh.lock');
  logged = [];
  fs.mkdirSync(path.dirname(workflow('a')), { recursive: true });
  fs.writeFileSync(workflow('a'), 'a v1');
  await installAt('2.1.0');
  fs.writeFileSync(workflow('show-it'), 'new skill'); // released in 2.2.0
});

describe('refreshInstalledSurfaces', () => {
  test('brings recorded outputs up to the running release', async () => {
    const result = await refresh();
    assert.equal(result.status, 'refreshed');
    assert.equal(fs.readFileSync(prompt('show-it'), 'utf8'), 'new skill');
    const record = await loadManifest(recordFile);
    assert.equal(record.version, '2.2.0');
    assert.equal(record.lastRefresh.by, '2.2.0');
    assert.equal(record.lastRefresh.error, null);
    assert.match(
      logged.join('\n'),
      /refreshed editor files to 2\.2\.0: 1 written/
    );
    assert.ok(!fs.existsSync(lockFile), 'lock released');
  });

  test('does nothing and writes nothing when already up to date', async () => {
    await refresh();
    const before = fs.statSync(recordFile).mtimeMs;
    logged = [];
    assert.equal((await refresh()).status, 'up-to-date');
    assert.equal(fs.statSync(recordFile).mtimeMs, before);
    assert.deepEqual(logged, []);
  });

  test('keeps the read guard in its home current, with nothing else to do', async () => {
    await refresh();
    const guard = path.join(home, '.tech-lead-stack/hooks/read-guard.mjs');
    fs.writeFileSync(guard, '// the release before\n');
    assert.equal((await refresh()).status, 'up-to-date');
    assert.match(fs.readFileSync(guard, 'utf8'), /The read guard/);
  });

  test('is turned off by TLS_AUTO_REFRESH=0', async () => {
    const result = await refresh({ env: { TLS_AUTO_REFRESH: '0' } });
    assert.equal(result.status, 'disabled');
    assert.ok(!fs.existsSync(prompt('show-it')));
  });

  test('does nothing without a record of surfaces (e.g. a remote server)', async () => {
    fs.rmSync(recordFile);
    assert.equal((await refresh()).status, 'no-record');
    assert.ok(!fs.existsSync(prompt('show-it')));
  });

  test('a clone never refreshes an npm install, and vice versa', async () => {
    fs.mkdirSync(path.join(root, '.git')); // now this server runs from a clone
    assert.equal((await refresh()).status, 'source-mismatch');
    fs.rmSync(path.join(root, '.git'), { recursive: true });

    const record = await loadManifest(recordFile);
    await saveManifest(
      { ...record, source: { kind: 'clone', root: '/somewhere/else' } },
      recordFile
    );
    assert.equal((await refresh()).status, 'source-mismatch');
    assert.ok(!fs.existsSync(prompt('show-it')));
  });

  test('an older npm server never rolls outputs back', async () => {
    assert.equal((await refresh({ version: '2.0.9' })).status, 'older-version');
    assert.ok(!fs.existsSync(prompt('show-it')));
  });

  test('skips while another session holds the lock, and takes over a dead one', async () => {
    fs.writeFileSync(
      lockFile,
      JSON.stringify({ pid: process.ppid, token: 'x' })
    );
    assert.equal((await refresh()).status, 'busy');

    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    fs.writeFileSync(lockFile, JSON.stringify({ pid: dead, token: 'x' }));
    assert.equal((await refresh()).status, 'refreshed');
  });

  test('a failure mid-apply keeps the old version, records the error and releases the lock', async () => {
    // A file where the prompts folder's new file must go makes that write fail.
    fs.rmSync(prompt('a'));
    fs.mkdirSync(path.dirname(prompt('a')), { recursive: true });
    fs.writeFileSync(workflow('a'), 'a v2');
    fs.writeFileSync(path.join(path.dirname(prompt('a')), 'blocker'), '');
    fs.writeFileSync(workflow('show-it'), 'new skill');
    fs.rmSync(path.dirname(prompt('show-it')), { recursive: true });
    fs.writeFileSync(path.dirname(prompt('show-it')), 'not a folder');

    const result = await refresh();
    assert.equal(result.status, 'failed');
    const record = await loadManifest(recordFile);
    assert.equal(record.version, '2.1.0', 'version not advanced');
    assert.ok(record.lastRefresh.error);
    assert.ok(!fs.existsSync(lockFile), 'lock released');
  });

  test('stops when its signal aborts, without throwing, and records why', async () => {
    // The real budget is AbortSignal.timeout(); an aborted signal stands in
    // for it deterministically (the fixture is too small to outlast 0 ms).
    const result = await refresh({ signal: AbortSignal.abort() });
    assert.equal(result.status, 'failed');
    const record = await loadManifest(recordFile);
    assert.match(record.lastRefresh.error, /planning|stopped/);
    assert.equal(record.version, '2.1.0');
  });

  test('never writes to stdout', async () => {
    const original = process.stdout.write;
    const written = [];
    process.stdout.write = (chunk, ...rest) => {
      written.push(String(chunk));
      return original.call(process.stdout, chunk, ...rest);
    };
    try {
      await refreshInstalledSurfaces({
        root,
        version: '2.2.0',
        env: {},
        home,
        recordFile,
        lockFile,
      });
    } finally {
      process.stdout.write = original;
    }
    assert.ok(
      !written.some((w) => w.includes('[tls]')),
      `stdout got: ${written.join('')}`
    );
  });

  test('a log callback that throws never escapes as a rejection', async () => {
    const result = await refresh({
      log: () => {
        throw new Error('stderr closed');
      },
    });
    assert.equal(result.status, 'refreshed');
  });
});

// Legacy fixture: what `init` 1.1.0–2.1.0 left behind — commands in
// ~/.claude/commands/tls recorded by hash, no `surfaces`, no `source`.
describe('adopting an install made by init <= 2.1.0', () => {
  let commands;
  const entry = (name, domainKey) => ({
    name,
    skill: name,
    ideEligible: true,
    domainKey,
    pack: domainKey === 'eng' ? 'developer' : domainKey,
    description: name,
  });

  async function legacyInstall({ names, server = 'slm-gate' }) {
    fs.writeFileSync(
      path.join(root, '.ai', 'agent-surfaces.json'),
      JSON.stringify({
        entries: [
          entry('ask', 'eng'),
          entry('pm-story-augmenter', 'pm'),
          entry('hr-brief', 'hr'),
          entry('show-it', 'eng'),
        ],
      })
    );
    const files = {};
    for (const name of names) {
      const file = path.join(commands, `${name}.md`);
      const body = `old ${name}: call \`mcp__${
        typeof server === 'function' ? server(name) : server
      }__get_skill\``;
      fs.writeFileSync(file, body);
      files[file] = hashOf(body);
    }
    await saveManifest({ version: '1.1.0', files }, recordFile);
  }

  beforeEach(() => {
    fs.rmSync(recordFile, { force: true });
    fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
    commands = path.join(home, '.claude', 'commands', 'tls');
    fs.mkdirSync(commands, { recursive: true });
  });

  test('takes it over with the server named in its commands and adds new skills', async () => {
    await legacyInstall({ names: ['ask', 'pm-story-augmenter', 'hr-brief'] });
    const result = await refresh();
    assert.equal(result.status, 'refreshed');
    const showIt = fs.readFileSync(path.join(commands, 'show-it.md'), 'utf8');
    assert.match(showIt, /mcp__slm-gate__get_skill/);
    const record = await loadManifest(recordFile);
    assert.deepEqual(record.source, { kind: 'npm' });
    assert.equal(record.surfaces[0].server, 'slm-gate');
    assert.deepEqual(record.packs, ['developer']);
    assert.deepEqual(record.surfaces[0].packs, ['developer']);
    assert.deepEqual(fs.readdirSync(commands).sort(), ['ask.md', 'show-it.md']);
    assert.match(logged.join('\n'), /took over the install made by 1\.1\.0/);
  });

  test('takes over an install that has no PM or recruiting commands', async () => {
    await legacyInstall({ names: ['ask'] });
    assert.equal((await refresh()).status, 'refreshed');
    assert.deepEqual(fs.readdirSync(commands).sort(), ['ask.md', 'show-it.md']);
  });

  for (const [name, setup, reason] of [
    [
      'no server named',
      { names: ['ask', 'pm-story-augmenter', 'hr-brief'], server: () => '' },
      /no server/,
    ],
    [
      'two different servers',
      {
        names: ['ask', 'pm-story-augmenter', 'hr-brief'],
        server: (n) => (n === 'ask' ? 'a' : 'b'),
      },
      /2 different servers/,
    ],
  ]) {
    test(`is left alone when unsure: ${name}`, async () => {
      await legacyInstall(setup);
      const before = fs.readdirSync(commands).sort();
      const result = await refresh();
      assert.equal(result.status, 'not-adoptable');
      assert.match(result.reason, reason);
      assert.deepEqual(
        fs.readdirSync(commands).sort(),
        before,
        'nothing written'
      );
      assert.equal((await loadManifest(recordFile)).surfaces, null);
    });
  }

  test('adoptLegacy reads only: it reports surfaces without writing', async () => {
    await legacyInstall({ names: ['ask', 'pm-story-augmenter', 'hr-brief'] });
    const record = await loadManifest(recordFile);
    const before = fs.statSync(recordFile).mtimeMs;
    const { surfaces } = await adoptLegacy({ record, home });
    assert.equal(surfaces[0].id, 'claude-code-commands');
    assert.equal(surfaces[0].files.length, 3);
    assert.equal(fs.statSync(recordFile).mtimeMs, before);
  });
});

// What `init` 2.2.0 and later recorded before packs existed: surfaces with
// `domains`, and every PM and recruiting command on disk.
describe('moving an install to the Developer pack plus its chosen packs', () => {
  let commands;
  const command = (name) => path.join(commands, `${name}.md`);

  async function installedWith(packs) {
    fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
    const entry = (name, pack) => ({
      name,
      skill: name,
      ideEligible: true,
      pack,
      description: name,
    });
    fs.writeFileSync(
      path.join(root, '.ai', 'agent-surfaces.json'),
      JSON.stringify({
        entries: [
          entry('ask', 'developer'),
          entry('pm-story-augmenter', 'pm'),
          entry('hr-brief', 'hr'),
        ],
      })
    );
    const { record } = await installSurfaces({
      record: await loadManifest(recordFile),
      surfaces: [
        {
          id: 'claude-code-commands',
          server: 'tls',
          packs: ['developer', 'pm', 'hr'],
        },
      ],
      root,
      home,
    });
    const surfaces = record.surfaces.map((s) => ({
      id: s.id,
      server: s.server,
      domains: ['eng', 'pm', 'hr'],
      files: s.files,
    }));
    await saveManifest(
      { ...record, version: '2.1.5', surfaces, ...(packs ? { packs } : {}) },
      recordFile
    );
  }

  beforeEach(() => {
    fs.rmSync(recordFile, { force: true });
    fs.rmSync(path.join(home, '.continue'), { recursive: true, force: true });
    commands = path.join(home, '.claude', 'commands', 'tls');
  });

  test('a record with domains and no packs ends with Developer commands only', async () => {
    await installedWith(null);
    const result = await refresh();
    assert.ok(
      !fs.existsSync(command('pm-story-augmenter')),
      'pm-story-augmenter.md still present after refresh'
    );
    assert.equal(result.status, 'refreshed');
    assert.deepEqual(fs.readdirSync(commands), ['ask.md']);
    const record = await loadManifest(recordFile);
    assert.deepEqual(record.packs, ['developer']);
    assert.deepEqual(record.surfaces[0].packs, ['developer']);
    assert.equal(record.surfaces[0].domains, undefined);
    assert.equal((await refresh()).status, 'up-to-date');
  });

  test('a pack the record names is kept', async () => {
    await installedWith(['developer', 'pm']);
    await refresh();
    assert.deepEqual(fs.readdirSync(commands).sort(), [
      'ask.md',
      'pm-story-augmenter.md',
    ]);
  });

  test('leaves a note that the user is shown once', async () => {
    await installedWith(null);
    fs.appendFileSync(command('pm-story-augmenter'), '\nmy own note\n');
    await refresh();
    const noteFile = path.join(path.dirname(recordFile), 'upgrade-note.json');
    const note = JSON.parse(fs.readFileSync(noteFile, 'utf8'));
    assert.deepEqual(note.removed, [command('hr-brief')]);
    assert.deepEqual(note.kept, [command('pm-story-augmenter')]);

    const { takeUpgradeNote } = await tsImport(
      '../../packages/core/src/lib/install-record.ts',
      import.meta.url
    );
    const text = await takeUpgradeNote(noteFile);
    assert.match(text, /now the Developer pack/);
    assert.match(text, /1 file .* removed/);
    assert.match(text, /`tech-lead-stack init --pm`/);
    assert.ok(text.includes(command('pm-story-augmenter')));
    assert.match(text, /`tech-lead-stack init` once to add the read guard/);
    assert.equal(
      await takeUpgradeNote(noteFile),
      null,
      'upgrade note shown twice'
    );
    assert.equal(
      typeof JSON.parse(fs.readFileSync(noteFile)).shownAt,
      'string'
    );
  });

  test('a note that cannot be written does not fail the refresh', async () => {
    await installedWith(null);
    // A folder where the note file must go makes the rename fail.
    fs.mkdirSync(path.join(path.dirname(recordFile), 'upgrade-note.json'));
    const result = await refresh();
    assert.equal(result.status, 'refreshed', 'refresh failed with its note');
    assert.match(logged.join('\n'), /upgrade note not written yet/);

    // It is tried again at each start until it is there; no temp file stays.
    const folder = path.dirname(recordFile);
    const noteFile = path.join(folder, 'upgrade-note.json');
    assert.deepEqual(
      fs.readdirSync(folder).filter((f) => f.endsWith('.tmp')),
      [],
      'a temp file was left behind'
    );
    fs.rmdirSync(noteFile);
    assert.equal((await refresh()).status, 'up-to-date');
    assert.ok(
      fs.statSync(noteFile, { throwIfNoEntry: false })?.isFile(),
      'the note was not written at the next start'
    );
    assert.deepEqual(JSON.parse(fs.readFileSync(noteFile)).removed, [
      command('hr-brief'),
      command('pm-story-augmenter'),
    ]);
    assert.equal((await loadManifest(recordFile)).pendingNote, null);
  });

  test('the note does not count files when none was removed', async () => {
    const noteFile = path.join(path.dirname(recordFile), 'upgrade-note.json');
    fs.writeFileSync(noteFile, JSON.stringify({ removed: [], kept: [] }));
    const { takeUpgradeNote } = await tsImport(
      '../../packages/core/src/lib/install-record.ts',
      import.meta.url
    );
    const text = await takeUpgradeNote(noteFile);
    assert.doesNotMatch(text, /0 files/, 'the note says 0 files were removed');
    assert.match(text, /now the Developer pack/);
    assert.match(text, /optional packs/);
  });

  test('an install that already names its packs gets no note', async () => {
    await installedWith(['developer']);
    await refresh();
    assert.ok(
      !fs.existsSync(path.join(path.dirname(recordFile), 'upgrade-note.json'))
    );
  });

  test('a packs entry that is not a list changes nothing, and says so', async () => {
    await installedWith('pm');
    const result = await refresh();
    assert.deepEqual(
      fs.readdirSync(commands).sort(),
      ['ask.md', 'hr-brief.md', 'pm-story-augmenter.md'],
      'a packs entry that is not a list removed files'
    );
    assert.equal(result.status, 'bad-packs');
    assert.equal((await loadManifest(recordFile)).packs, 'pm');
    assert.match(logged.join('\n'), /"packs" .* is not a list/);
  });

  test('a pack name this version does not know stays in the record', async () => {
    await installedWith(['pm', 'legal']);
    await refresh();
    const record = await loadManifest(recordFile);
    assert.deepEqual(record.packs, ['developer', 'pm', 'legal']);
    assert.deepEqual(record.surfaces[0].packs, ['developer', 'pm']);
  });

  test('an empty packs list is an install from before packs: it gets the note', async () => {
    await installedWith([]);
    await refresh();
    assert.ok(
      fs.existsSync(path.join(path.dirname(recordFile), 'upgrade-note.json')),
      'files were removed with no note'
    );
    assert.deepEqual((await loadManifest(recordFile)).packs, ['developer']);
  });

  test('a command the user edited is kept and named', async () => {
    await installedWith(null);
    fs.appendFileSync(command('pm-story-augmenter'), '\nmy own note\n');
    const result = await refresh();
    assert.equal(result.status, 'refreshed');
    assert.ok(fs.existsSync(command('pm-story-augmenter')));
    assert.ok(!fs.existsSync(command('hr-brief')));
    const record = await loadManifest(recordFile);
    assert.deepEqual(record.lastRefresh.kept, [command('pm-story-augmenter')]);
    assert.match(logged.join('\n'), /1 removed, 1 left alone/);
  });
});

describe('project launcher copies at a refresh', () => {
  // A project that links one launcher folder to a clone: the recorded copy
  // path now reaches the clone's own file.
  for (const linked of ['.agents', path.join('.agents', 'pm-workflows')]) {
    test(`nothing is removed through a linked ${linked}`, async () => {
      const cloneFile = path.join(root, '.agents', 'pm-workflows', 'pm-x.md');
      fs.mkdirSync(path.dirname(cloneFile), { recursive: true });
      fs.writeFileSync(cloneFile, 'pm v1');
      const project = path.join(home, 'project');
      fs.mkdirSync(path.dirname(path.join(project, linked)), {
        recursive: true,
      });
      fs.symlinkSync(path.join(root, linked), path.join(project, linked));
      const copy = path.join(project, '.agents', 'pm-workflows', 'pm-x.md');
      const record = await loadManifest(recordFile);
      record.files[copy] = hashOf('pm v1');
      await saveManifest(record, recordFile);

      await refresh();
      assert.ok(
        fs.existsSync(cloneFile),
        'the clone’s launcher was removed through a linked folder'
      );
    });
  }

  test('are pruned, and nothing is written into the project', async () => {
    const copy = (name) =>
      path.join(home, 'project', '.agents', 'workflows', `${name}.md`);
    fs.mkdirSync(path.dirname(copy('a')), { recursive: true });
    fs.writeFileSync(copy('mission-architect'), 'old launcher');
    fs.writeFileSync(copy('a'), 'a v0');
    const record = await loadManifest(recordFile);
    record.files[copy('mission-architect')] = hashOf('old launcher');
    record.files[copy('a')] = hashOf('a v0');
    await saveManifest(record, recordFile);

    assert.equal((await refresh()).status, 'refreshed');
    assert.deepEqual(fs.readdirSync(path.dirname(copy('a'))), ['a.md']);
    assert.equal(fs.readFileSync(copy('a'), 'utf8'), 'a v0');
    const after = await loadManifest(recordFile);
    assert.deepEqual(
      after.surfaces.find((s) => s.id === 'project-workflows').files,
      [copy('a')]
    );
  });
});

// An older install.sh linked each ~/.cursor/skills/<name>/SKILL.md to a skill
// file in the clone, so an editor could read skill text from disk.
describe('old Cursor links into the toolbox', () => {
  const skill = (name) =>
    path.join(home, '.cursor', 'skills', name, 'SKILL.md');
  const link = (name, target) => {
    fs.mkdirSync(path.dirname(skill(name)), { recursive: true });
    fs.symlinkSync(target, skill(name));
  };

  beforeEach(async () => {
    // A clone, whose one Cursor skill is `ask` (both the manifest and the
    // registry say so: the renderer reads one or the other).
    fs.mkdirSync(path.join(root, '.git'));
    fs.mkdirSync(path.join(root, '.ai', 'skills'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ai', 'skills', 'ask.md'), 'skill text');
    fs.writeFileSync(
      path.join(root, '.ai', 'cursor-skills.manifest'),
      'ask|.agents/workflows/a.md\n'
    );
    fs.writeFileSync(
      path.join(root, '.ai', 'agent-surfaces.json'),
      JSON.stringify({
        entries: [
          {
            name: 'ask',
            skill: 'ask',
            ideEligible: true,
            domainKey: 'eng',
            pack: 'developer',
            description: 'ask',
            skillPath: '.ai/skills/ask.md',
            workflowPath: '.agents/workflows/a.md',
          },
        ],
      })
    );
    const record = await loadManifest(recordFile);
    const source = { kind: 'clone', root: fs.realpathSync(root) };
    await saveManifest({ ...record, source }, recordFile);
  });

  test('are replaced by what the Cursor surface renders; other links stay', async () => {
    link('ask', path.join(root, '.ai', 'skills', 'ask.md'));
    link('workflow-ask', path.join(root, '.agents', 'workflows', 'a.md'));
    link('mine', path.join(home, 'elsewhere.md'));

    const result = await refresh();
    assert.equal(result.status, 'refreshed');
    assert.ok(
      !fs.lstatSync(skill('ask')).isSymbolicLink(),
      'old link ~/.cursor/skills/ask/SKILL.md still points into the toolbox'
    );
    assert.equal(fs.readFileSync(skill('ask'), 'utf8'), 'a v1');
    assert.ok(!fs.existsSync(path.dirname(skill('workflow-ask'))));
    assert.ok(fs.lstatSync(skill('mine')).isSymbolicLink());
    const record = await loadManifest(recordFile);
    assert.ok(record.surfaces.some((s) => s.id === 'cursor-skills'));
    assert.match(logged.join('\n'), /2 old Cursor links replaced/);
  });

  test('nothing is added when there is no such link', async () => {
    await refresh();
    const record = await loadManifest(recordFile);
    assert.ok(!record.surfaces.some((s) => s.id === 'cursor-skills'));
  });
});
