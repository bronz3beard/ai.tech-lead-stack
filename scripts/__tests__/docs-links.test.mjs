// A doc that names a file of this repository links to it, and no doc links to
// a file that is gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { relativeLinks, unlinkedFiles } from '../lib/doc-links.mjs';
import { repoFiles, root } from '../lib/text-guard.mjs';

const docs = repoFiles([
  'docs',
  'apps/dashboard/docs',
  'README.md',
  'ONBOARDING.md',
  'CONTRIBUTING.md',
])
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({
    file,
    markdown: fs.readFileSync(path.join(root, file), 'utf8'),
  }));
const exists = (name) => fs.existsSync(path.join(root, name));

test('a file is linked the first time a section names it', () => {
  const problems = docs.flatMap(({ file, markdown }) =>
    unlinkedFiles({ file, markdown, exists }).map(({ name }) => {
      const to = path.posix.relative(path.posix.dirname(file), name);
      return `${file}: write [\`${name}\`](${to})`;
    })
  );
  assert.deepEqual(problems, []);
});

test('every relative link leads to a file', () => {
  const broken = docs.flatMap(({ file, markdown }) =>
    relativeLinks(file, markdown)
      .filter((link) => !exists(link.path))
      .map((link) => `${file} links to ${link.path}`)
  );
  assert.deepEqual(broken, []);
});

test('the rule: once per section, not in headings, code or other links', () => {
  const names = (markdown) =>
    unlinkedFiles({ file: 'docs/a.md', markdown, exists: () => true }).map(
      (found) => found.name
    );
  assert.deepEqual(names('Run `install.sh`, then `install.sh`.'), [
    'install.sh',
  ]);
  assert.deepEqual(names('[`install.sh`](../install.sh) and `install.sh`'), []);
  assert.deepEqual(names('[x](../install.sh)\n\n## Two\n\n`install.sh`'), [
    'install.sh',
  ]);
  assert.deepEqual(names('## `install.sh`\n\n```\n`docs/b.md`\n```\n'), []);
  assert.deepEqual(names('Your own `.ai/rtk-run` and `AGENTS.md`'), []);
  assert.deepEqual(
    relativeLinks('docs/a.md', '[x](../apps/(lab)/x.ts)').map((l) => l.path),
    ['apps/(lab)/x.ts']
  );
});
