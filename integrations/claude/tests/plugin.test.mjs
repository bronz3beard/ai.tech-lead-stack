// The Claude plugin that puts the recruiting, product and design commands in the
// `/` menu: each command is a launcher that loads its skill through the server
// and holds no skill text. The folder is committed, so these tests read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { commandFiles } from '../scripts/generate-plugin.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const AdmZip = createRequire(path.join(root, 'packages/core/package.json'))(
  'adm-zip'
);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plugin = path.join(root, 'integrations/claude/plugin');
const committed = Object.fromEntries(
  fs
    .readdirSync(plugin, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '.DS_Store')
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const name = path.relative(plugin, file).split(path.sep).join('/');
      return [name, fs.readFileSync(file, 'utf8')];
    })
);
const optional = JSON.parse(read('.ai/agent-surfaces.json')).entries.filter(
  (entry) => ['hr', 'pm', 'design'].includes(entry.pack)
);
const skillFile = (entry) =>
  ['.ai/skills', '.ai/pm-skills', '.ai/hr-skills']
    .map((folder) => `${folder}/${entry.fetchName}.md`)
    .find((file) => fs.existsSync(path.join(root, file)));
/** A skill that deploys or scales is one the server asks a person about. */
const gated = (entry) =>
  /^phase:\s*(deploy|scale)\s*$/m.test(read(skillFile(entry)));
const textOf = (entry) => committed[`skills/${entry.name}/SKILL.md`];

test('the committed commands are the ones the generator writes', () => {
  const written = Object.fromEntries(
    Object.entries(committed).filter(([name]) => name.startsWith('skills/'))
  );
  assert.deepEqual(
    written,
    commandFiles(),
    'run node integrations/claude/scripts/generate-plugin.mjs'
  );
});

test('the plugin holds one command per recruiting, product and design skill', () => {
  assert.equal(JSON.parse(committed['.claude-plugin/plugin.json']).name, 'tls');
  assert.deepEqual(
    Object.keys(committed).sort(),
    [
      '.claude-plugin/plugin.json',
      'README.md',
      ...optional.map((entry) => `skills/${entry.name}/SKILL.md`),
    ].sort()
  );
  assert.equal(optional.filter((entry) => entry.pack === 'hr').length, 7);
});

test("the plugin carries what Claude's directory requires", () => {
  const manifest = JSON.parse(committed['.claude-plugin/plugin.json']);
  assert.equal(manifest.license, 'MIT');
  assert.ok(committed['README.md'].split(/\s+/).length >= 40);
});

test('each command loads its skill through the server and holds no skill text', () => {
  for (const entry of optional) {
    const [, frontmatter, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
      textOf(entry)
    );
    assert.deepEqual(
      frontmatter.split('\n').map((line) => line.split(':')[0]),
      ['name', 'description'],
      entry.name
    );
    assert.ok(body.includes(`skillName: "${entry.fetchName}"`), entry.name);
    assert.ok(body.includes('get_skills'), entry.name);
    assert.ok(body.includes('tell the\nuser and stop.'), entry.name);
    assert.ok(body.split('\n').length < 16, `${entry.name} is too long`);
  }
});

test('a command never claims a person started a skill that needs their approval', () => {
  assert.ok(optional.some(gated), 'no gated skill to check');
  for (const entry of optional) {
    assert.equal(
      textOf(entry).includes('actorType'),
      !gated(entry),
      entry.name
    );
    assert.equal(textOf(entry).includes('+ menu'), gated(entry), entry.name);
  }
});

test('the upload file holds the committed folder', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-plugin-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const file = path.join(out, 'tls.zip');
  execFileSync(process.execPath, [
    path.join(root, 'integrations/claude/scripts/generate-plugin.mjs'),
    '--zip',
    file,
  ]);
  const zipped = new AdmZip(file)
    .getEntries()
    .filter((entry) => !entry.isDirectory)
    .map((entry) => entry.entryName);
  assert.deepEqual(zipped.sort(), Object.keys(committed).sort());
});
