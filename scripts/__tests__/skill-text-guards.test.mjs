// No skill or launcher may send an agent to the web app: a skill's use is
// recorded only by the MCP server, and results go to the chat or a markdown
// file. This scans every hand-written file in .ai and .agents for web-app
// terms. Hits that still exist are listed in guard-allowlists.json under
// "skill-text-guards"; the test fails for a hit that is not listed and for a
// listed entry that no longer hits, so the list can only shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardProblems, repoFiles } from '../lib/text-guard.mjs';

// Written by `npm run generate:registry`, never by hand.
const GENERATED = [
  '.ai/agent-surfaces.json',
  '.ai/skills.graph.json',
  '.ai/cursor-skills.manifest',
];
const TERMS = [
  'curl',
  'TECH_LEAD_API_KEY',
  'TECH_LEAD_STACK_URL',
  '/api/',
  'localhost:3000',
  '/chat',
  'Chat UI',
  'Agent Chat',
  'dashboard',
  'e2b',
];

test('skills and launchers name the web app only where allowlisted', () => {
  const problems = guardProblems({
    guard: 'skill-text-guards',
    files: repoFiles(['.ai', '.agents']).filter((f) => !GENERATED.includes(f)),
    terms: Object.fromEntries(TERMS.map((term) => [term, term])),
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
