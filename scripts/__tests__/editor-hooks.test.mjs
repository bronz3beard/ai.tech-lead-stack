// The editors' read-guard adapters (packages/core/src/install/editors/):
// each writes exactly its entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeCode } from '../../packages/core/src/install/editors/claude-code.mjs';

const COMMAND =
  '"/usr/bin/node" "/home/u/.tech-lead-stack/hooks/read-guard.mjs" --editor claude-code';

/** A settings folder for one test, named by CLAUDE_CONFIG_DIR. */
function profile(t, settings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-profile-'));
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
  });
  const file = path.join(dir, 'settings.json');
  if (settings) fs.writeFileSync(file, JSON.stringify(settings, null, 2));
  return { file, read: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}

test('Claude Code: adds its hook entry and its deny rules beside what is there', (t) => {
  const own = {
    matcher: 'Bash',
    hooks: [{ type: 'command', command: 'mine' }],
  };
  const before = {
    model: 'opus',
    hooks: { PreToolUse: [own], Stop: [] },
    permissions: { deny: ['Read(./.env)'], allow: ['Bash(ls)'] },
  };
  const { read } = profile(t, before);

  assert.equal(claudeCode.install({ command: COMMAND }), true);
  const after = read();
  assert.deepEqual(after.hooks.PreToolUse, [
    own,
    {
      matcher: 'Read|Grep|Glob|Bash|WebFetch',
      hooks: [{ type: 'command', command: COMMAND }],
    },
  ]);
  assert.deepEqual(after.permissions.deny, [
    'Read(./.env)',
    'Read(**/skills.pack)',
    'Read(//**/skills.pack)',
  ]);
});
