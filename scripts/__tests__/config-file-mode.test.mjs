// Editor configs can hold keys in server `env` blocks (#269): rewriting one
// must keep its permissions, and a new one is private to its owner.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeContinueServer } from '../../packages/core/src/install/continue-config.mjs';
import {
  updateJsonFile,
  withServer,
} from '../../packages/core/src/install/mcp-json.mjs';

const modeOf = (file) => fs.statSync(file).mode & 0o777;
const server = { command: 'npx', args: ['-y', 'tech-lead-stack@1'] };

function inScratch(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-mode-'));
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('config writers keep a private file private', {
  skip: process.platform === 'win32' && 'no Unix permission bits',
}, () => {
  test('updateJsonFile keeps a 0600 file at 0600', () =>
    inScratch((dir) => {
      const file = path.join(dir, '.claude.json');
      fs.writeFileSync(file, '{"oauthAccount":{}}\n', { mode: 0o600 });
      fs.chmodSync(file, 0o600);

      assert.equal(
        updateJsonFile(file, (c) => withServer(c, 'tls', server)),
        true
      );

      assert.equal(modeOf(file).toString(8), '600');
    }));

  test('updateJsonFile creates a new file at 0600', () =>
    inScratch((dir) => {
      const file = path.join(dir, '.cursor', 'mcp.json');

      updateJsonFile(file, (c) => withServer(c, 'tls', server));

      assert.equal(modeOf(file).toString(8), '600');
    }));

  test('updateJsonFile keeps a shared 0644 file at 0644', () =>
    inScratch((dir) => {
      const file = path.join(dir, 'mcp.json');
      fs.writeFileSync(file, '{}\n');
      fs.chmodSync(file, 0o644);

      updateJsonFile(file, (c) => withServer(c, 'tls', server));

      assert.equal(modeOf(file).toString(8), '644');
    }));

  test('writeContinueServer keeps a 0600 file at 0600', () =>
    inScratch((dir) => {
      const file = path.join(dir, 'config.yaml');
      fs.writeFileSync(file, 'models: []\n');
      fs.chmodSync(file, 0o600);

      writeContinueServer({ file, server: { name: 'tls', ...server } });

      assert.equal(modeOf(file).toString(8), '600');
    }));
});
