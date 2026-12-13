import {
  assertKnownSkills,
  parseClassOverrides,
  parseLocalModelClass,
} from '../class-overrides';

describe('parseLocalModelClass', () => {
  it('returns undefined when unset or blank (nothing is filtered)', () => {
    expect(parseLocalModelClass(undefined)).toBeUndefined();
    expect(parseLocalModelClass('')).toBeUndefined();
    expect(parseLocalModelClass('  ')).toBeUndefined();
  });

  it('accepts small, mid and large, ignoring case and spaces', () => {
    expect(parseLocalModelClass('small')).toBe('small');
    expect(parseLocalModelClass(' Mid ')).toBe('mid');
    expect(parseLocalModelClass('LARGE')).toBe('large');
  });

  it.each(['medium', 'big', '35b'])('throws for "%s"', (raw) => {
    expect(() => parseLocalModelClass(raw)).toThrow(
      /LOCAL_MODEL_CLASS: ".*" is not a class\. Use small, mid, large/
    );
  });
});

describe('parseClassOverrides', () => {
  it('returns no overrides when unset or blank', () => {
    expect(parseClassOverrides(undefined).size).toBe(0);
    expect(parseClassOverrides('').size).toBe(0);
    expect(parseClassOverrides('   ').size).toBe(0);
  });

  it('reads skill=class pairs, ignoring spaces and case in the class', () => {
    const overrides = parseClassOverrides(
      'pr-automator=small, planning-expert = MID'
    );
    expect(overrides.get('pr-automator')).toBe('small');
    expect(overrides.get('planning-expert')).toBe('mid');
  });

  it('uses the last value when a skill is named twice', () => {
    expect(parseClassOverrides('ask=mid,ask=large').get('ask')).toBe('large');
  });

  it.each([
    ['a class that does not exist', 'ask=huge'],
    ['a missing class', 'ask='],
    ['a missing equals sign', 'ask'],
    ['a missing skill name', '=mid'],
    ['a trailing comma', 'ask=mid,'],
    ['a skill name with capitals', 'Ask=mid'],
  ])('throws with the example for %s', (_label, raw) => {
    expect(() => parseClassOverrides(raw)).toThrow(
      /LOCAL_SKILL_CLASS_OVERRIDES: cannot read [\s\S]*small, mid, large[\s\S]*Example:/
    );
  });
});

describe('assertKnownSkills', () => {
  const overrides = parseClassOverrides('ask=mid,typo-skill=small');

  it('passes when every name is a known skill', () => {
    expect(() =>
      assertKnownSkills(parseClassOverrides('ask=mid'), ['ask', 'show-it'])
    ).not.toThrow();
  });

  it('names every unknown skill', () => {
    expect(() => assertKnownSkills(overrides, ['ask'])).toThrow(
      /no skill named "typo-skill"/
    );
  });
});
