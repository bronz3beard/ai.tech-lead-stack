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
];

describe('Phase 0 stack discovery', () => {
  it.each(CONVERTED)(
    '%s calls discover_stack, keeps get_skills, guesses no stack',
    (name) => {
      const text = fs.readFileSync(path.join(SKILLS, `${name}.md`), 'utf8');
      expect(text).toMatch(/call the MCP `discover_stack` tool once/);
      expect(text).toMatch(/If the tool is missing, say so and stop\./);
      expect(text).toMatch(/`get_skills` tool/);
      expect(text).not.toMatch(/`package\.json`, `tsconfig\.json`/);
    }
  );
});
