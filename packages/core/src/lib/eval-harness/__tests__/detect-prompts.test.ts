import { detectPrompt, isPromptPath } from '../detect-prompts';

const doc = (...front: string[]) =>
  ['---', ...front, '---', '# Body'].join('\n');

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

describe('detectPrompt', () => {
  it('gives a file without targets or modes one unknown candidate, blast 0', () => {
    const t = detectPrompt({
      path: '.claude/agents/a.md',
      text: doc('name: a'),
    });
    expect([t?.id, t?.blast, t?.provider.candidates]).toEqual([
      '.claude/agents/a.md#prompt:a',
      0,
      [{ name: 'agent-host', locality: 'unknown' }],
    ]);
  });

  it.each([
    ['no name', '.ai/skills/x.md', doc('description: x')],
    ['a name that is not a string', '.ai/skills/x.md', doc('name: [a]')],
    ['no frontmatter', '.ai/skills/x.md', '# Just text'],
    ['invalid YAML', '.ai/skills/x.md', doc('name: [unclosed')],
    ['a path outside the globs', 'docs/x.md', doc('name: x')],
  ])('ignores a file with %s', (_label, path, text) => {
    expect(detectPrompt({ path, text })).toBeNull();
  });
});
