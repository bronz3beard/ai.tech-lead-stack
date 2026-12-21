// The docs must not keep a term the spring clean retires: a renamed tool, a
// replaced flag, a removed skill, a gateway named in the toolbox. The test
// fails for a hit that guard-allowlists.json does not list, and for a listed
// entry that no longer hits, so each slice that updates a doc deletes that
// doc's entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardProblems, repoFiles } from '../lib/text-guard.mjs';

const DOCS = [
  'docs',
  'README.md',
  'ONBOARDING.md',
  'AGENTS.md',
  'packages/core/README.md',
];
// Design and decision records keep the words of their day.
const RECORDS = /^docs\/(designs|decisions)\//;
const LITERAL_TERMS = [
  '--domains',
  'capacity-planner',
  'mission-architect',
  'verification-auditor',
  'agent-optimizer',
  'pm-release-note-drafter',
  'pm-design-system-auditor',
  'pr-design-review-init',
  'competitive-analysis',
  'antigravity/knowledge',
  'slm-gate',
  'TLS_ADAPTER',
  'reflexion_loop_sub',
];

test('docs use an outdated term only where allowlisted', () => {
  const problems = guardProblems({
    guard: 'docs-terms',
    files: repoFiles(DOCS).filter((file) => !RECORDS.test(file)),
    terms: {
      // `get_skills` is the tool that stays; `get_skill` alone goes.
      get_skill: /get_skill(?!s)/,
      // The file is `dummy-skill.md`; the skills table shows `Dummy Skill`.
      'dummy-skill': /dummy[- ]skill/i,
      ...Object.fromEntries(LITERAL_TERMS.map((term) => [term, term])),
    },
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
