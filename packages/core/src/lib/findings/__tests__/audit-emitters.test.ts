import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parseFrontmatter } from '../../skills/safe-matter';

const REPO_ROOT = path.join(__dirname, '../../../../../..');
/** The audit skills that leave a findings.json (policy `findings-file`). */
const EMITTERS = [
  'security-audit',
  'technical-debt-auditor',
  'clean-code',
  'product-strategist',
];

describe('audit skills that write findings.json', () => {
  it('have the findings-file policy to follow', () => {
    const policy = path.join(REPO_ROOT, '.ai/policies/findings-file.md');
    expect(existsSync(policy)).toBe(true);
  });

  it.each(EMITTERS)(
    '%s cites the policy and still runs on every target, from small models up (LR1)',
    (name) => {
      const file = path.join(REPO_ROOT, '.ai/skills', `${name}.md`);
      const { data } = parseFrontmatter(readFileSync(file, 'utf8'));
      expect(data.policies).toContain('findings-file');
      expect(data.modes).toContain('write');
      expect(new Set(data.targets)).toEqual(
        new Set(['local', 'api', 'subscription'])
      );
      expect(data.minModelClass).toBe('small');
    }
  );
});
