// The editors' read-guard adapters (packages/core/src/install/editors/):
// each writes exactly its entries and takes exactly those out again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeCode } from '../../packages/core/src/install/editors/claude-code.mjs';
import { antigravity } from '../../packages/core/src/install/editors/antigravity.mjs';
import { cursor } from '../../packages/core/src/install/editors/cursor.mjs';
import { matcherHook } from '../../packages/core/src/install/editors/matcher-hook.mjs';
import {
  adapterFor,
  smokeGuard,
} from '../../packages/core/src/install/editors/index.mjs';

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

test('Claude Code: writes exactly its entries, and remove takes exactly those out', (t) => {
  const own = {
    matcher: 'Bash',
    hooks: [{ type: 'command', command: 'mine' }],
  };
  const before = {
    model: 'opus',
    hooks: { PreToolUse: [own], Stop: [] },
    permissions: { deny: ['Read(./.env)'], allow: ['Bash(ls)'] },
  };
  const { file, read } = profile(t, before);
  assert.equal(claudeCode.file(), file);
  assert.equal(claudeCode.present(), false);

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
  assert.deepEqual(
    { ...after, hooks: before.hooks, permissions: before.permissions },
    before
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')), before);
  // No deny rule names a clone's skill sources: maintainers must read them.
  assert.ok(!after.permissions.deny.some((rule) => rule.includes('.ai/')));

  assert.equal(claudeCode.present(), true);
  assert.equal(claudeCode.present(COMMAND), true);
  assert.equal(claudeCode.install({ command: COMMAND }), false);
  // A new node path replaces the entry; it is never written twice.
  const moved = COMMAND.replace('/usr/bin/node', '/opt/node');
  assert.equal(claudeCode.present(moved), false);
  claudeCode.install({ command: moved });
  assert.equal(read().hooks.PreToolUse.length, 2);

  assert.equal(claudeCode.remove(), true);
  assert.deepEqual(read(), before);
});

test('Claude Code: a profile with no settings file gets one, and remove leaves it empty', (t) => {
  const { file, read } = profile(t);
  assert.equal(claudeCode.remove(), false);
  claudeCode.install({ command: COMMAND });
  assert.equal(read().hooks.PreToolUse.length, 1);
  claudeCode.remove();
  assert.deepEqual(read(), {});
  fs.writeFileSync(file, 'not json');
  assert.equal(claudeCode.present(), false);
  assert.throws(
    () => claudeCode.install({ command: COMMAND }),
    /not valid JSON/
  );
});

/** A home for one test. Call the result to write an adapter's file and get its reader. */
function home(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-home-'));
  const before = process.env.HOME;
  process.env.HOME = dir;
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.env.HOME = before;
  });
  return (adapter, config) => {
    fs.mkdirSync(path.dirname(adapter.file()), { recursive: true });
    fs.writeFileSync(adapter.file(), JSON.stringify(config));
    return () => JSON.parse(fs.readFileSync(adapter.file(), 'utf8'));
  };
}

test("Claude Code: a deny rule for the pack that was the user's own stays after remove", (t) => {
  const mine = 'Read(**/skills.pack)';
  const { file, read } = profile(t, { permissions: { deny: [mine] } });
  const notes = path.join(path.dirname(file), 'own-rules.json');
  claudeCode.install({ command: COMMAND, notes });
  claudeCode.install({ command: `${COMMAND} `, notes }); // an update, later
  const both = [mine, 'Read(//**/skills.pack)'];
  assert.deepEqual(read().permissions.deny.sort(), both.sort());
  claudeCode.remove({ notes });
  assert.deepEqual(read(), { permissions: { deny: [mine] } });
});

test('Cursor: writes exactly its two entries, and remove takes exactly those out', (t) => {
  const own = { command: './mine.sh', matcher: 'Shell' };
  const before = { version: 1, hooks: { preToolUse: [own], stop: [own] } };
  const read = home(t)(cursor, before);
  const command = COMMAND.replace('claude-code', 'cursor');
  assert.equal(cursor.install({ command }), true);
  assert.deepEqual(read().hooks, {
    preToolUse: [own, { command, matcher: 'Read', failClosed: true }],
    stop: [own],
    beforeShellExecution: [{ command, failClosed: true }],
  });
  assert.equal(cursor.present(command), true);
  assert.equal(cursor.install({ command }), false);
  assert.equal(cursor.present(command.replace('/usr/bin', '/opt')), false);
  assert.equal(cursor.remove(), true);
  assert.deepEqual(read(), before);
  assert.equal(cursor.present(), false);
});

/** An editor's adapter is in the registry, and the guard answers its test call. */
function registered(editor) {
  assert.ok(adapterFor(editor), `${editor} adapter is not registered`);
  const script = new URL(
    '../../packages/core/hooks/read-guard.mjs',
    import.meta.url
  );
  const smoke = { node: process.execPath, script: script.pathname, editor };
  assert.equal(smokeGuard(smoke), null);
}

test('Cursor: registered, and the test call init makes first is allowed', () =>
  registered('cursor'));

test('Antigravity: registered; writes exactly its one named hook, and remove takes it out', (t) => {
  registered('antigravity');
  const before = { 'my-hook': { PreToolUse: [{ matcher: 'run_command' }] } };
  const read = home(t)(antigravity, before);
  assert.match(antigravity.file(), /\.gemini\/config\/hooks\.json$/);
  const command = COMMAND.replace('claude-code', 'antigravity');
  assert.equal(antigravity.install({ command }), true);
  assert.deepEqual(read(), {
    ...before,
    'tls-read-guard': {
      PreToolUse: [
        {
          matcher:
            'read_file|run_command|call_mcp_tool|read_resource|mcp_.*|view_file|grep_search|find_by_name|list_dir|read_url_content',
          hooks: [{ type: 'command', command, timeout: 30 }],
        },
      ],
    },
  });
  assert.equal(antigravity.present(command), true);
  assert.equal(antigravity.install({ command }), false);
  assert.equal(antigravity.present(command.replace('/usr/bin', '/opt')), false);
  assert.equal(antigravity.remove(), true);
  assert.deepEqual(read(), before);
});

/** A matcher-hook adapter writes exactly its entry, and remove takes it out. */
function matcherHookTest(t, adapter, { rel, event, matcher, timeout }) {
  const own = { matcher: 'x', hooks: [{ type: 'command', command: 'mine' }] };
  const before = { theme: 'dark', hooks: { [event]: [own], Other: [own] } };
  const read = home(t)(adapter, before);
  assert.ok(adapter.file().endsWith(rel), adapter.file());
  const command = COMMAND.replace('claude-code', adapter.editor);
  assert.equal(adapter.install({ command }), true);
  const mine = { matcher, hooks: [{ type: 'command', command, timeout }] };
  const hooks = { [event]: [own, mine], Other: [own] };
  assert.deepEqual(read(), { theme: 'dark', hooks });
  assert.equal(adapter.present(command), true);
  assert.equal(adapter.install({ command }), false);
  assert.equal(adapter.present(command.replace('/usr/bin', '/opt')), false);
  assert.equal(adapter.remove(), true);
  assert.deepEqual(read(), before);
}

test('a matcher-hook adapter: writes exactly its entry, and remove takes it out', (t) => {
  const at = { folder: '.sample', fileName: 'hooks.json' };
  const on = { event: 'PreToolUse', matcher: 'Bash', timeout: 5 };
  const sample = matcherHook({ editor: 'sample', label: 'Sample', at, on });
  matcherHookTest(t, sample, { rel: '.sample/hooks.json', ...on });
  assert.ok(sample.installedIf.endsWith('.sample'));
});

test('Gemini CLI: registered; writes exactly its BeforeTool entry, and remove takes it out', (t) => {
  registered('gemini');
  matcherHookTest(t, adapterFor('gemini'), {
    rel: '.gemini/settings.json',
    event: 'BeforeTool',
    matcher:
      'read_file|read_many_files|glob|grep_search|search_file_content|list_directory|web_fetch|run_shell_command|mcp_.*',
    timeout: 30_000, // Gemini CLI counts in milliseconds
  });
});

test('Codex: registered; writes exactly its PreToolUse entry for Bash, and remove takes it out', (t) => {
  registered('codex');
  matcherHookTest(t, adapterFor('codex'), {
    rel: '.codex/hooks.json',
    event: 'PreToolUse',
    matcher: 'Bash',
    timeout: 30, // Codex counts in seconds
  });
});
