/**
 * @jest-environment node
 */
import matter from 'gray-matter';
import { stripGuard, withGuard } from '../skill-guard';

describe('the tls-guard lines', () => {
  const source = '---\nname: ask\ncost: ~100 tokens\n---\n# Ask\n';

  it('sit inside the frontmatter, change no parsed value, and strip clean', () => {
    const guarded = withGuard(source, 'ask');
    expect(guarded.split('\n')[1]).toMatch(/^# tls-guard: STOP\./);
    expect(guarded).toContain('get_skills (skillName: ask)');
    expect(guarded).not.toMatch(/tls-guard:.*cost:/);
    expect(matter(guarded).data).toEqual(matter(source).data);
    expect(stripGuard(guarded)).toBe(source);
  });

  it('are rewritten when one is missing, edited or moved', () => {
    const guarded = withGuard(source, 'ask');
    expect(withGuard(guarded, 'ask')).toBe(guarded);
    expect(withGuard(guarded.replace('STOP', 'Please stop'), 'ask')).toBe(
      guarded
    );
    expect(withGuard(`${source}# tls-guard: extra\n`, 'ask')).toBe(guarded);
  });
});
