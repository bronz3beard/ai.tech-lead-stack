// No skill or launcher may send an agent to the web app. This scans every
// hand-written file in .ai and .agents for web-app terms. The test fails for
// a hit that guard-allowlists.json does not list, and for a listed entry that
// no longer hits, so the list can only shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  anyCase,
  guardProblems,
  repoFiles,
  termsIn,
} from '../lib/text-guard.mjs';

// Written by `npm run generate:registry`, never by hand.
const GENERATED = [
  '.ai/agent-surfaces.json',
  '.ai/skills.graph.json',
  '.ai/cursor-skills.manifest',
];
const TERMS = ['curl', '/api/', 'localhost:3000', '/chat', 'e2b'];
// Names of the web app and its settings, however they are capitalised.
const ANY_CASE_TERMS = [
  'TECH_LEAD_API_KEY',
  'TECH_LEAD_STACK_URL',
  'Chat UI',
  'Agent Chat',
  'dashboard',
];

const terms = {
  ...Object.fromEntries(TERMS.map((term) => [term, term])),
  ...Object.fromEntries(ANY_CASE_TERMS.map((term) => [term, anyCase(term)])),
};

test('a web-app name is caught in any case', () => {
  for (const sample of [
    'CHAT UI',
    'agent chat',
    'Dashboard',
    'tech_lead_api_key',
    'Tech_Lead_Stack_Url',
  ])
    assert.equal(
      termsIn(sample, terms).length,
      1,
      `skill-text-guards: "${sample}" is not caught`
    );
});

test('skills and launchers name the web app only where allowlisted', () => {
  const problems = guardProblems({
    guard: 'skill-text-guards',
    files: repoFiles(['.ai', '.agents']).filter((f) => !GENERATED.includes(f)),
    terms,
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});

// Server events and hooks read these call arguments: only the web app's words
// leave the telemetry sections.
test('the telemetry sections keep teamRole, loopRunId and actorType', () => {
  for (const skill of ['dev-team-orchestrator', 'qa-handover-generator']) {
    const file = new URL(`../../.ai/skills/${skill}.md`, import.meta.url);
    const text = fs.readFileSync(file, 'utf8');
    for (const name of ['teamRole', 'loopRunId', 'actorType'])
      assert.ok(text.includes(name), `${skill} no longer names ${name}`);
  }
});
