import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  findIssueProblems,
  findProblems,
  isExempt,
} from '../check-pr-merging.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const template = fs.readFileSync(
  path.join(repoRoot, '.github', 'pull_request_template.md'),
  'utf8'
);

const filled = (order, conflicts) =>
  template
    .replace(/- Merge order:.*/, `- Merge order: ${order}`)
    .replace(/- Conflicts:.*/, `- Conflicts: ${conflicts}`);

describe('the Merging section of a pull request description', () => {
  test('the template as it comes fails on both lines', () => {
    const problems = findProblems(template);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /merge order/);
    assert.match(problems[1], /conflicts/);
  });

  test('the template with both lines filled passes', () => {
    assert.deepEqual(findProblems(filled('any order', 'none expected')), []);
  });

  test('one empty line fails with that line named', () => {
    const problems = findProblems(filled('after #12', '<!-- later -->'));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /conflicts/);
  });

  test('a description without the section fails', () => {
    assert.deepEqual(findProblems('## Description\n\n- fix: a thing\n'), [
      'it has no "## Merging" section',
    ]);
    assert.deepEqual(findProblems(''), ['it has no "## Merging" section']);
  });

  test('a section that exists only inside a comment does not count', () => {
    const body = '<!--\n## Merging\n- Merge order: any\n- Conflicts: none\n-->';
    assert.deepEqual(findProblems(body), ['it has no "## Merging" section']);
  });

  test('an unclosed comment hides the rest of the description', () => {
    const problems = findProblems(filled('any order', '<!-- none expected'));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /conflicts/);
  });

  test('a comment rebuilt by nesting does not count as words', () => {
    const problems = findProblems(filled('any order', '<!<!---->-- none -->'));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /conflicts/);
  });

  test('words under a later heading do not count', () => {
    const body =
      '## Merging\n\n- Merge order:\n- Conflicts:\n\n## Notes\n\n- Merge order: any order\n- Conflicts: none\n';
    assert.equal(findProblems(body).length, 2);
  });

  test('a value wrapped onto the next line counts', () => {
    const body =
      '## Merging\n\n- Merge order:\n  after #12\n- Conflicts:\n  `docs/skills.md`: run the generator again\n';
    assert.deepEqual(findProblems(body), []);
  });

  test('a tool that writes its own section with bold labels passes', () => {
    const body = [
      '### Merging',
      '',
      '- **Order.** Merge the pull requests one at a time, lowest number first.',
      '- **If GitHub reports a conflict** (because `main` changed), on the branch:',
      '  1. Rebase the branch on `main`.',
      '',
    ].join('\n');
    assert.deepEqual(findProblems(body), []);
  });

  test('a value that only puts the answer off fails', () => {
    for (const value of ['TBD', 'tbd.', 'later', 'see later', '?', 'N/A']) {
      assert.equal(findProblems(filled(value, value)).length, 2, value);
    }
    assert.deepEqual(findProblems(filled('any order', 'none')), []);
  });

  test('bold labels without words after them fail', () => {
    const body = '## Merging\n\n- **Order.**\n- **Conflicts.**\n';
    assert.equal(findProblems(body).length, 2);
  });
});

describe('the Related issues section of a pull request description', () => {
  const issues = (value) =>
    template.replace(/- Issues:.*/, `- Issues: ${value}`);

  test('the template as it comes fails', () => {
    const problems = findIssueProblems(template);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /Related issues/);
  });

  test('an issue number, an issue link or an explicit none passes', () => {
    assert.deepEqual(findIssueProblems(issues('Closes #12')), []);
    assert.deepEqual(findIssueProblems(issues('Part of #12, #14')), []);
    assert.deepEqual(
      findIssueProblems(issues('https://github.com/o/r/issues/12 (follow-up)')),
      []
    );
    assert.deepEqual(findIssueProblems(issues('none, a typo fix')), []);
  });

  test('words without an issue or "none" fail', () => {
    assert.equal(findIssueProblems(issues('the retro work')).length, 1);
    assert.equal(findIssueProblems(issues('TBD')).length, 1);
  });

  test('a closing keyword anywhere passes without the section', () => {
    assert.deepEqual(
      findIssueProblems('Closes #207\n\n### The change\n\nText.'),
      []
    );
    assert.deepEqual(findIssueProblems('This fixes #3.'), []);
  });

  test('a keyword in a comment or a quote, or "none" in a comment, does not count', () => {
    assert.equal(findIssueProblems('<!-- Closes #207 -->').length, 1);
    assert.equal(findIssueProblems('Clo<!-- x -->ses #12').length, 1);
    assert.equal(findIssueProblems('> GitHub reads "Closes #12".').length, 1);
    assert.equal(findIssueProblems(issues('<!-- none -->')).length, 1);
  });

  test('a description without the section or a keyword fails', () => {
    assert.equal(findIssueProblems('## Description\n\nText.').length, 1);
  });
});

describe('pull requests that need no Merging section', () => {
  test('Dependabot and the release pull request are let through', () => {
    assert.equal(isExempt('dependabot[bot]'), true);
    assert.equal(isExempt('tech-lead-stack-release[bot]'), true);
  });

  test('every other author is checked, whatever the branch is called', () => {
    assert.equal(isExempt('someone'), false);
    assert.equal(isExempt('some-app[bot]'), false);
    assert.equal(isExempt(''), false);
  });
});
