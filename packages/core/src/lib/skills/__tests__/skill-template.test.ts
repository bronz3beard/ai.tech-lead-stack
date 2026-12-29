/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';

import { frontmatterSchema } from '../frontmatter-schema';
import { menuLineProblems } from '../menu-line';
import { missingPublicFields } from '../required-fields';
import { parseFrontmatter } from '../safe-matter';

const TEMPLATE = path.resolve(
  __dirname,
  '../../../../../../templates/SKILL_TEMPLATE.md'
);

/** Every problem CI would report for a real skill with this frontmatter. */
function problems(data: Record<string, unknown>): string[] {
  const parsed = frontmatterSchema.safeParse(data);
  if (!parsed.success)
    return parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`
    );
  const { name, surface, audience = [], category = null } = parsed.data;
  const { summary = null } = parsed.data;
  return [
    ...missingPublicFields({ file: name, surface, audience, category }),
    ...menuLineProblems({ surface, ideEligible: true, category, summary }),
  ];
}

const { data } = parseFrontmatter(fs.readFileSync(TEMPLATE, 'utf8'));

it('a new skill made from the template has every field that CI asks for', () => {
  expect(problems(data)).toEqual([]);
});

it.each(['kind', 'phase', 'audience', 'category', 'summary'])(
  'would notice a template without %s',
  (field) => {
    expect(problems({ ...data, [field]: undefined })).toHaveLength(1);
  }
);
