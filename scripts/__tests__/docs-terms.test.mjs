// The docs must not keep a term the spring clean retires: a renamed tool, a
// replaced flag, a removed skill, a gateway named in the toolbox. The test
// fails for a hit that guard-allowlists.json does not list, and for a listed
// entry that no longer hits, so each slice that updates a doc deletes that
// doc's entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  root,
  anyCase,
  guardProblems,
  repoFiles,
  termsIn,
} from '../lib/text-guard.mjs';

const DOCS = [
  'docs',
  'README.md',
  'ONBOARDING.md',
  'AGENTS.md',
  'packages/core/README.md',
];
// Design and decision records keep the words of their day.
const RECORDS = /^docs\/(designs|decisions)\//;
const ANY_CASE_TERMS = [
  'capacity-planner',
  'mission-architect',
  'verification-auditor',
  'agent-optimizer',
  'pm-release-note-drafter',
  'pm-design-system-auditor',
  'pr-design-review-init',
  'competitive-analysis',
  'antigravity/knowledge',
  'TLS_ADAPTER',
  'reflexion_loop_sub',
];

const terms = {
  // `get_skills` is the tool that stays; `get_skill` alone goes.
  get_skill: /get_skill(?!s)/,
  // The file is `dummy-skill.md`; the skills table shows `Dummy Skill`.
  'dummy-skill': /dummy[- ]skill/i,
  // Also written `SLM-Gate`, `SLM Gate`, `SML Gate`, `small-language-model-gate`.
  'slm-gate': /slm[-_ ]?gate|sml gate|small-language-model-gate|mcp-gate/i,
  '--domains': '--domains',
  ...Object.fromEntries(ANY_CASE_TERMS.map((term) => [term, anyCase(term)])),
};

test('an outdated term is caught in any case', () => {
  for (const sample of [
    'SLM-Gate',
    'SLM Gate',
    'SML Gate',
    'small-language-model-gate',
    ...ANY_CASE_TERMS.map((term) => term.toUpperCase()),
  ])
    assert.equal(
      termsIn(sample, terms).length,
      1,
      `docs-terms: "${sample}" is not caught`
    );
});

// The spring clean ends (SC-17c) with two exceptions: the web app's own guide,
// which the split plan rewrites (S1, S18), and the gateway guide, whose examples
// use a real gateway. A new doc entry needs the owner's word or a plan step.
test('the allowlist holds only the web app and gateway guides', () => {
  const allowlists = JSON.parse(
    fs.readFileSync(
      path.join(root, 'scripts/__tests__/guard-allowlists.json'),
      'utf8'
    )
  );
  assert.deepEqual(
    Object.keys(allowlists['docs-terms']),
    ['docs/mcp-proxy-setup.md', 'docs/web-app.md'],
    'docs-terms: only the gateway and web app guides may be allowlisted'
  );
});

test('docs use an outdated term only where allowlisted', () => {
  const problems = guardProblems({
    guard: 'docs-terms',
    files: repoFiles(DOCS).filter((file) => !RECORDS.test(file)),
    terms,
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
