// The one-file Claude Desktop extension (.mcpb): what the app's settings boxes
// give the server, and that the built file starts on its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { settingsFromApp } from '../extension/settings.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const read = (file) =>
  JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const manifest = read('integrations/claude/extension/manifest.json');
const corePackage = read('packages/core/package.json');

/** What the app puts in the environment with every box left as it comes. */
const untouched = () =>
  Object.fromEntries(
    Object.entries(manifest.server.mcp_config.env).map(([name, value]) => [
      name,
      value.replace(/\$\{user_config\.(\w+)\}/g, (_match, key) =>
        String(manifest.user_config[key].default)
      ),
    ])
  );

test('nothing is collected until the person allows it', () => {
  const env = settingsFromApp(untouched(), corePackage);
  assert.equal(env.TLS_USAGE_LOG, undefined);
  assert.equal(env.TECH_LEAD_STACK_URL, undefined);
  assert.equal(env.TECH_LEAD_API_KEY, undefined);
  assert.equal(env.TLS_PACKS, 'hr=false,pm=false,design=false');
});

test('a ticked box and filled fields reach the server', () => {
  const env = settingsFromApp(
    {
      ...untouched(),
      TLS_USAGE_LOG: 'true',
      TECH_LEAD_STACK_URL: 'https://metrics.example.com',
      TECH_LEAD_API_KEY: 'tls_example',
    },
    corePackage
  );
  assert.equal(env.TLS_USAGE_LOG, '1');
  assert.equal(env.TECH_LEAD_STACK_URL, 'https://metrics.example.com');
  assert.equal(env.TECH_LEAD_API_KEY, 'tls_example');
});

test('an unfilled field the app leaves as a placeholder is dropped', () => {
  const env = settingsFromApp(
    { TECH_LEAD_API_KEY: '${user_config.metrics_token}' },
    corePackage
  );
  assert.equal(env.TECH_LEAD_API_KEY, undefined);
});

test('the update check is on only while its box is ticked', () => {
  const published = {
    repository: { url: 'git+https://github.com/example/toolbox.git' },
  };
  assert.equal(
    settingsFromApp(untouched(), published).TLS_UPDATE_URL,
    'https://api.github.com/repos/example/toolbox/releases/tags/desktop'
  );
  const off = { ...untouched(), TLS_UPDATE_NOTICE: 'false' };
  assert.equal(settingsFromApp(off, published).TLS_UPDATE_URL, undefined);
});

test(
  'the built extension starts on its own, with no skill text on disk',
  { timeout: 240_000 },
  (t) => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-mcpb-'));
    t.after(() => fs.rmSync(out, { recursive: true, force: true }));
    const bundle = path.join(out, 'tech-lead-stack.mcpb');
    const run = (script, ...args) =>
      execFileSync(process.execPath, [path.join(root, script), ...args], {
        cwd: root,
        encoding: 'utf8',
      });
    run('integrations/claude/extension/build.mjs', bundle);
    assert.match(
      run('integrations/claude/extension/smoke.mjs', bundle),
      /smoke test passed/
    );
  }
);
