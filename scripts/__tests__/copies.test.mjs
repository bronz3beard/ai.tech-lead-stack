import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tsImport } from 'tsx/esm/api';

import {
  copyOwned,
  hashOf,
  loadManifest,
  ownership,
  packsOf,
  readManifest,
  removeOwned,
  saveManifest,
  writeManifest,
  writeOwned,
} from '../../packages/core/src/install/copies.mjs';

let dir;
let manifest;
const source = () => path.join(dir, 'source.md');
const dest = () => path.join(dir, 'skills', 'x', 'SKILL.md');

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-copies-'));
  fs.writeFileSync(source(), 'v1');
  manifest = { version: '1.0.0', files: {} };
});

describe('copyOwned', () => {
  test('writes a new file and records it', () => {
    assert.equal(
      copyOwned({ from: source(), to: dest(), manifest }),
      'written'
    );
    assert.equal(fs.readFileSync(dest(), 'utf8'), 'v1');
    assert.equal(manifest.files[dest()], hashOf('v1'));
  });

  test('refreshes its own unchanged file with the new version', () => {
    copyOwned({ from: source(), to: dest(), manifest });
    fs.writeFileSync(source(), 'v2');
    assert.equal(
      copyOwned({ from: source(), to: dest(), manifest }),
      'written'
    );
    assert.equal(fs.readFileSync(dest(), 'utf8'), 'v2');
  });

  test('keeps a file someone edited', () => {
    copyOwned({ from: source(), to: dest(), manifest });
    fs.writeFileSync(dest(), 'my edits');
    fs.writeFileSync(source(), 'v2');
    assert.equal(copyOwned({ from: source(), to: dest(), manifest }), 'kept');
    assert.equal(fs.readFileSync(dest(), 'utf8'), 'my edits');
  });

  test("never replaces a clone install's symlink", () => {
    fs.mkdirSync(path.dirname(dest()), { recursive: true });
    fs.symlinkSync(source(), dest());
    assert.equal(copyOwned({ from: source(), to: dest(), manifest }), 'kept');
    assert.ok(fs.lstatSync(dest()).isSymbolicLink());
    assert.equal(ownership(dest(), manifest), 'theirs');
  });
});

describe('writeOwned', () => {
  test('writes generated content with its mode, then reports it current', () => {
    const to = path.join(dir, '.ai', 'run');
    const write = () =>
      writeOwned({ to, content: '#!/bin/bash\n', manifest, mode: 0o755 });
    assert.equal(write(), 'written');
    assert.equal(fs.statSync(to).mode & 0o777, 0o755);
    assert.equal(manifest.files[to], hashOf('#!/bin/bash\n'));
    fs.chmodSync(to, 0o644);
    assert.equal(write(), 'same');
    assert.equal(fs.statSync(to).mode & 0o777, 0o755, 'mode not restored');
  });

  test('adopts an identical file and sets its mode', () => {
    const to = path.join(dir, 'run');
    fs.writeFileSync(to, 'same', { mode: 0o644 });
    assert.equal(
      writeOwned({ to, content: 'same', manifest, mode: 0o755 }),
      'same'
    );
    assert.equal(fs.statSync(to).mode & 0o777, 0o755);
  });

  test('keeps a file someone edited', () => {
    const to = path.join(dir, 'run');
    fs.writeFileSync(to, 'mine');
    assert.equal(writeOwned({ to, content: 'ours', manifest }), 'kept');
    assert.equal(fs.readFileSync(to, 'utf8'), 'mine');
  });
});

describe('removeOwned', () => {
  test('previews, then removes only unchanged files and their empty folders', () => {
    copyOwned({ from: source(), to: dest(), manifest });
    const edited = path.join(dir, 'prompts', 'plan.prompt');
    copyOwned({ from: source(), to: edited, manifest });
    fs.writeFileSync(edited, 'my edits');

    const preview = removeOwned({ manifest, apply: false });
    assert.deepEqual(preview, { removed: [dest()], kept: [edited] });
    assert.ok(fs.existsSync(dest()), 'a preview must not delete');

    removeOwned({ manifest, apply: true });
    assert.ok(!fs.existsSync(path.join(dir, 'skills')), 'empty folders remain');
    assert.equal(fs.readFileSync(edited, 'utf8'), 'my edits');
  });
});

describe('a project folder that is a link (to a clone)', () => {
  for (const linked of ['.agents', path.join('.agents', 'workflows'), '.ai']) {
    test(`uninstall removes nothing through a linked ${linked}`, () => {
      const clone = path.join(dir, 'clone');
      const project = path.join(dir, 'project');
      const rel =
        linked === '.ai'
          ? path.join('.ai', 'rtk-run')
          : path.join('.agents', 'workflows', 'ask.md');
      fs.mkdirSync(path.dirname(path.join(clone, rel)), { recursive: true });
      fs.writeFileSync(path.join(clone, rel), 'v1');
      fs.mkdirSync(path.dirname(path.join(project, linked)), {
        recursive: true,
      });
      fs.symlinkSync(path.join(clone, linked), path.join(project, linked));
      const copy = path.join(project, rel);
      manifest.files[copy] = hashOf('v1');

      const result = removeOwned({ manifest, apply: true });
      assert.ok(
        fs.existsSync(path.join(clone, rel)),
        'uninstall removed the clone’s file through a linked folder'
      );
      assert.equal(ownership(copy, manifest), 'theirs');
      assert.deepEqual(result, { removed: [], kept: [copy] });
    });
  }

  test('a linked folder above a home file changes nothing', () => {
    // ~/.claude as a link into a dotfiles folder is the user's own layout.
    fs.mkdirSync(path.join(dir, 'dotfiles'));
    fs.symlinkSync(path.join(dir, 'dotfiles'), path.join(dir, '.claude'));
    const file = path.join(dir, '.claude', 'commands', 'tls', 'ask.md');
    copyOwned({ from: source(), to: file, manifest });
    assert.equal(ownership(file, manifest), 'ours');
  });
});

describe('files of the toolbox itself in the record', () => {
  // `init` run inside the clone once recorded the clone's own launchers as
  // copies. They are the source: uninstall must never remove them.
  test('uninstall keeps them, by any path, and still removes real copies', () => {
    const clone = path.join(dir, 'clone');
    const launcher = path.join(clone, '.agents', 'workflows', 'ask.md');
    fs.mkdirSync(path.dirname(launcher), { recursive: true });
    fs.writeFileSync(launcher, 'v1');
    fs.symlinkSync(clone, path.join(dir, 'alias'));
    const viaAlias = path.join(dir, 'alias', '.agents', 'workflows', 'ask.md');
    manifest.files[launcher] = hashOf('v1');
    manifest.files[viaAlias] = hashOf('v1');
    copyOwned({ from: source(), to: dest(), manifest });

    const result = removeOwned({ manifest, apply: true, root: clone });
    assert.ok(
      fs.existsSync(launcher),
      'uninstall removed the toolbox’s own launcher'
    );
    assert.deepEqual(result, {
      removed: [dest()],
      kept: [launcher, viaAlias],
    });
  });
});

describe('the install record', () => {
  const recordFile = () => path.join(dir, 'state', 'installed.json');

  test('reads a record written by init <= 2.1.0 with the new keys unset', () => {
    fs.mkdirSync(path.dirname(recordFile()), { recursive: true });
    fs.writeFileSync(
      recordFile(),
      JSON.stringify({ version: '1.1.0', files: { '/a': 'h' } })
    );
    assert.deepEqual(readManifest(recordFile()), {
      version: '1.1.0',
      files: { '/a': 'h' },
      source: null,
      surfaces: null,
      lastRefresh: null,
      packs: null,
      pendingNote: null,
      choices: null,
    });
  });

  test('keeps the installed packs across a load and a save', async () => {
    const packs = ['developer', 'pm'];
    await saveManifest({ version: '3.0.0', files: {}, packs }, recordFile());
    await saveManifest(await loadManifest(recordFile()), recordFile());
    assert.deepEqual(
      JSON.parse(fs.readFileSync(recordFile(), 'utf8')).packs,
      packs,
      'installed.json lost "packs" after save'
    );
  });

  test('the TS reader sees the packs the install code saved', async () => {
    const { readInstalledPacks } = await tsImport(
      '../../packages/core/src/lib/install-record.ts',
      import.meta.url
    );
    assert.deepEqual(await readInstalledPacks(recordFile()), ['developer']);
    await saveManifest({ files: {}, packs: ['hr', 'nope'] }, recordFile());
    assert.deepEqual(await readInstalledPacks(recordFile()), [
      'developer',
      'hr',
    ]);
    assert.deepEqual(packsOf({ packs: ['hr', 'nope'] }), ['developer', 'hr']);
    // Not a list: no pack is read from it, and nothing is lost on reading.
    assert.deepEqual(packsOf({ packs: 'pm' }), ['developer']);
    fs.writeFileSync(recordFile(), JSON.stringify({ packs: 'pm' }));
    assert.equal(readManifest(recordFile()).packs, 'pm');
  });

  test('reads a missing or corrupt record as empty', () => {
    assert.equal(readManifest(recordFile()).version, null);
    fs.mkdirSync(path.dirname(recordFile()), { recursive: true });
    fs.writeFileSync(recordFile(), '{ not json');
    assert.deepEqual(readManifest(recordFile()).files, {});
  });

  test('writes atomically: no temp file is left and the result parses', async () => {
    const record = {
      version: '2.2.0',
      files: {},
      source: { kind: 'npm' },
      surfaces: [],
      lastRefresh: null,
      packs: ['developer'],
      pendingNote: null,
      choices: null,
    };
    writeManifest(record, recordFile());
    assert.deepEqual(readManifest(recordFile()), record);

    await saveManifest({ ...record, version: '2.3.0' }, recordFile());
    assert.equal((await loadManifest(recordFile())).version, '2.3.0');
    assert.deepEqual(fs.readdirSync(path.dirname(recordFile())), [
      'installed.json',
    ]);
  });
});
