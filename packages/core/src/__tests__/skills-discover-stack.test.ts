/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';

const SKILLS = path.resolve(__dirname, '../../../../.ai/skills');

/** Skills whose Phase 0 takes the stack from the `discover_stack` MCP tool. */
const CONVERTED = [
  'accessibility-auditor',
  'agent-optimizer',
  'ask',
  'changelog-generator',
  'clean-code',
  'code-review-checklist',
  'codebase-onboarding-intelligence',
  'daily-standup',
  'design-system-review',
  'feature-design-assistant',
  'mission-architect',
  'mission-control',
];

describe('Phase 0 stack discovery', () => {
  it.each(CONVERTED)(
    '%s calls discover_stack, keeps get_skills, guesses no stack',
    (name) => {
      const text = fs.readFileSync(path.join(SKILLS, `${name}.md`), 'utf8');
      expect(text).toMatch(/call the MCP `discover_stack` tool\s+once/);
      expect(text).toMatch(/If the tool is missing, say so and\s+stop\./);
      expect(text).toMatch(/reuse a result already in this\s+conversation/);
      expect(text).toMatch(/never infer the stack\s+by\s+reading files/);
      // mission-control discovers in a gate, not a Phase 0 with get_skills.
      if (name !== 'mission-control') expect(text).toMatch(/`get_skills` tool/);
      expect(text).not.toMatch(/`package\.json`, `tsconfig\.json`/);
    }
  );
});
