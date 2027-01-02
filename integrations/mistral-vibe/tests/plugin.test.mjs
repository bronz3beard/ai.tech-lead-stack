// The Mistral Vibe plugin that puts the toolbox skills in the `/` menu: each
// launcher loads its skill through the server's `get_skills` tool and holds no
// skill text. The folder is committed, so these tests read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launcherFiles } from '../scripts/generate-plugin.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plugin = path.join(root, 'integrations/mistral-vibe/plugin');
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
const eligible = JSON.parse(read('.ai/agent-surfaces.json')).entries.filter(
  (entry) => entry.ideEligible
);
const textOf = (entry) => committed[`skills/${entry.name}/SKILL.md`];

test('the committed launchers are the ones the generator writes', () => {
  const written = Object.fromEntries(
    Object.entries(committed).filter(([name]) => name.startsWith('skills/'))
  );
  assert.deepEqual(
    written,
    launcherFiles(),
    'run node integrations/mistral-vibe/scripts/generate-plugin.mjs'
  );
});

test('the plugin holds one launcher per ideEligible skill', () => {
  assert.deepEqual(
    Object.keys(committed).sort(),
    [
      'README.md',
      'mcp.json',
      'plugin.json',
      ...eligible.map((entry) => `skills/${entry.name}/SKILL.md`),
    ].sort()
  );
});

test('the manifest is a valid Agent Plugins 1.0 plugin.json', () => {
  const manifest = JSON.parse(committed['plugin.json']);
  assert.equal(
    manifest.$schema,
    'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json'
  );
  assert.equal(manifest.name, 'mistral-vibe');
  assert.ok(manifest.version, 'version is required for /plugins display');
  assert.ok(manifest.description, 'description is shown in /plugins');
});

test('the mcp.json uses the Agent Plugins 1.0 schema with no hardcoded paths', () => {
  const mcp = JSON.parse(committed['mcp.json']);
  assert.equal(
    mcp.$schema,
    'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'
  );
  assert.deepEqual(mcp.mcpServers, {});
  // The server path is installation-specific; an empty mcpServers means the
  // user registers the MCP server separately (see the integration README).
  assert.ok(
    !JSON.stringify(mcp).includes('/Users' + '/'),
    'no machine paths'
  );
});

test('each launcher loads its skill through the server and holds no skill text', () => {
  for (const entry of eligible) {
    const text = textOf(entry);
    const [, frontmatter, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
      text
    );
    assert.ok(frontmatter, `${entry.name}: valid frontmatter`);
    const keys = frontmatter.split('\n').map((line) => line.split(':')[0]);
    assert.deepEqual(keys, ['name', 'description'], entry.name);
    assert.ok(
      frontmatter.includes(`name: ${entry.name}`),
      `${entry.name}: name matches folder`
    );
    assert.ok(body.includes('get_skills'), `${entry.name}: uses get_skills`);
    assert.ok(
      body.includes(`skillName: "${entry.fetchName}"`),
      `${entry.name}: passes the fetchName`
    );
    assert.ok(
      body.includes('actorType: "USER"'),
      `${entry.name}: passes actorType USER`
    );
    assert.ok(
      body.includes('tell the\nuser and stop.'),
      `${entry.name}: fail-closed behaviour present`
    );
    assert.ok(body.split('\n').length < 16, `${entry.name} is too long`);
  }
});

test('no launcher leaks a skill body or a machine-specific path', () => {
  const homePrefix = '/Users' + '/';
  for (const [name, text] of Object.entries(committed)) {
    assert.ok(
      !text.includes(homePrefix),
      `${name}: no developer-specific path`
    );
    // The launcher is a stub: it must not contain skill instructions.
    if (name.startsWith('skills/')) {
      assert.ok(text.split('\n').length <= 16, `${name} is a stub, not a skill`);
    }
  }
});
