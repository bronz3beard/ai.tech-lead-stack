import { isPromptPath } from '../detect-prompts';

describe('isPromptPath', () => {
  it.each([
    ['.ai/skills/retro.md', true],
    ['.ai/pm-skills/x.md', true],
    ['.claude/skills/review/SKILL.md', true],
    ['.claude/agents/critic.md', true],
    // pinned miss (detector limits): prompt files outside the fixed globs
    ['docs/x.md', false],
    ['.ai/skills/nested/x.md', false],
  ])('%s ⇒ %s', (file, expected) => {
    expect(isPromptPath(file)).toBe(expected);
  });
});
