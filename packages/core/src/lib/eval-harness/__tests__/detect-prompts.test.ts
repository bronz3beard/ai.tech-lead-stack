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
  it('reads name, targets and modes from the frontmatter', () => {
    const text = doc(
      'name: retro',
      'targets: [local, api]',
      'modes: [read-only, mcp]'
    );
    expect(detectPrompt({ path: '.ai/skills/retro.md', text })).toEqual({
      id: '.ai/skills/retro.md#prompt:retro',
      file: '.ai/skills/retro.md',
      line: 1,
      callee: 'prompt',
      class: 'prompt',
      provider: {
        name: 'agent-host',
        locality: 'dynamic',
        candidates: [
          { name: 'agent-host', locality: 'cloud' },
          { name: 'agent-host', locality: 'local' },
        ],
        evidence: 'frontmatter targets: local, api',
      },
      blast: 2,
      blastSignals: [
        { level: 2, signal: 'modes: mcp', file: '.ai/skills/retro.md' },
      ],
    });
  });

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

  it('gives write mode blast 1', () => {
    const text = doc('name: a', 'modes: [write]');
    expect(detectPrompt({ path: '.claude/agents/a.md', text })?.blast).toBe(1);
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
