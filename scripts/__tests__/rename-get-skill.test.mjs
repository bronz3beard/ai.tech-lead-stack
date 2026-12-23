// SC-9a: skill text and docs name the `get_skills` tool, never `get_skill`.
// The rename is done by scripts/rename-get-skill.mjs, which can be re-run
// after another branch edits the same files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renameGetSkill } from '../rename-get-skill.mjs';

const script = fileURLToPath(
  new URL('../rename-get-skill.mjs', import.meta.url)
);

test('the rename covers single names, pairs and prefixed names', () => {
  const cases = [
    ['load it with `get_skill`.', 'load it with `get_skills`.'],
    ['call `get_skills` or `get_skill` first', 'call `get_skills` first'],
    ['use `get_skills`/`get_skill` tools', 'use `get_skills` tools'],
    ['via `get_skill`/`get_skills`.', 'via `get_skills`.'],
    ['so `get_skill` and `get_skills` cannot', 'so `get_skills` cannot'],
    ['`get_skill`/`get_skills` return a skill', '`get_skills` returns a skill'],
    ['acquired via `get_skill(s)` so', 'acquired via `get_skills` so'],
    ['prefixed as mcp_tls_get_skill or', 'prefixed as mcp_tls_get_skills or'],
    ['the MCP get_skill tool (skillName', 'the MCP get_skills tool (skillName'],
    ['`get_skills` stays', '`get_skills` stays'],
  ];
  for (const [before, after] of cases)
    assert.equal(renameGetSkill(before), after, before);
});

test('the ALLOWED tool list keeps get_skill while the server registers it', () => {
  const line = 'Toolbox tools: `list_skills`, `get_skills`, `get_skill`, `x`,';
  assert.equal(renameGetSkill(line), line);
});

test('no skill text or doc names get_skill', () => {
  const result = spawnSync(process.execPath, [script, '--check'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
