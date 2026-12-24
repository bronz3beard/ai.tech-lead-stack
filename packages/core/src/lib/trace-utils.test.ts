import * as fc from 'fast-check';
import {
  isSkillTrace,
  normalizeSkillName,
  projectNameOrNull,
} from './trace-utils';

describe('name normalization (property-based)', () => {
  // The pre-ReDoS-fix implementation, kept as the behavioural reference.
  const legacySkillName = (name: string) =>
    name
      .toLowerCase()
      .trim()
      .replace(/\.md$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  it('matches the legacy normalization for any non-blank input', async () => {
    await fc.assert(
      fc.property(fc.string(), (name) => {
        fc.pre(name.trim() !== '');
        expect(normalizeSkillName(name)).toBe(legacySkillName(name));
      })
    );
  });

  it('always yields a kebab-case slug', async () => {
    await fc.assert(
      fc.property(fc.string(), (name) => {
        expect(normalizeSkillName(name)).toMatch(/^([a-z0-9]+(-[a-z0-9]+)*)?$/);
        expect(projectNameOrNull(name) ?? '').toMatch(
          /^([a-z0-9]+(-[a-z0-9]+)*)?$/
        );
      })
    );
  });
});

describe('name normalization', () => {
  it('collapses separators and trims surrounding dashes', () => {
    expect(normalizeSkillName('--Planning   Expert--.md')).toBe(
      'planning-expert'
    );
    expect(projectNameOrNull('  My___Project!! ')).toBe('my-project');
  });

  it('stays fast on long runs of dashes', () => {
    const input = `a${'-'.repeat(50_000)}!`;
    const started = Date.now();

    expect(normalizeSkillName(input)).toBe('a');
    expect(projectNameOrNull(input)).toBe('a');
    expect(Date.now() - started).toBeLessThan(100);
  });
});

describe('isSkillTrace', () => {
  it("should return true when name is 'skill' or 'skill.md'", () => {
    expect(isSkillTrace('skill')).toBe(true);
    expect(isSkillTrace('skill.md')).toBe(true);
  });

  it("should return true when skillName is 'skill' or 'skill.md'", () => {
    expect(isSkillTrace(undefined, 'skill')).toBe(true);
    expect(isSkillTrace('other', 'skill.md')).toBe(true);
  });

  it('should return false for normal trace names and skill names', () => {
    expect(isSkillTrace('skill:planning-expert')).toBe(false);
    expect(isSkillTrace('generation:test')).toBe(false);
    expect(isSkillTrace('my-custom-skill')).toBe(false);

    expect(isSkillTrace('skill:planning-expert', 'planning-expert')).toBe(
      false
    );
    expect(isSkillTrace('generation:test', 'test-skill')).toBe(false);
  });
});

describe('projectNameOrNull', () => {
  it.each([
    ['  MyProject  ', 'myproject'],
    ['@scope/repo-name', 'repo-name'],
    ['path/to/my-project', 'my-project'],
    ['owner/ai.my-repo', 'my-repo'],
    ['my-repo-mcp', 'my-repo'],
    ['my-project-wt-login', 'my-project-wt-login'],
    ['tech-lead-stack-wt-login', 'tech-lead-stack-wt-login'],
  ])('reads %j as %s, with no special names', (name, expected) => {
    expect(projectNameOrNull(name)).toBe(expected);
  });

  it('normalises a real project name', () => {
    expect(projectNameOrNull('My_Repo')).toBe('my-repo');
  });

  it.each([undefined, null, '', '  ', 'unknown', 'Global', 'all'])(
    'returns null for %p, never the default project',
    (name) => {
      expect(projectNameOrNull(name)).toBeNull();
    }
  );
});
