import { frontmatterSchema } from '../frontmatter-schema';

const valid = {
  name: 'demo',
  description: 'A demo skill.',
  cost: '~100 tokens',
  modes: ['read-only'],
  surface: 'public',
  phase: 'build',
  kind: 'skill',
  domain: 'eng',
  ownership: { drive: 'human', approve: 'human' },
  targets: ['local'],
  minModelClass: 'small',
};

describe('frontmatterSchema', () => {
  it('accepts a complete frontmatter block', () => {
    expect(frontmatterSchema.safeParse(valid).success).toBe(true);
  });

  it.each(['model', 'tools', 'effort'])(
    'rejects the client-specific key %s',
    (key) => {
      const result = frontmatterSchema.safeParse({ ...valid, [key]: 'x' });
      expect(result.success).toBe(false);
    }
  );

  it('rejects an unknown key inside ownership', () => {
    const result = frontmatterSchema.safeParse({
      ...valid,
      ownership: { drive: 'human', approve: 'human', model: 'x' },
    });
    expect(result.success).toBe(false);
  });

  it.each(['minModelClass', 'kind', 'domain', 'ownership', 'targets'] as const)(
    'requires %s',
    (key) => {
      const { [key]: _omitted, ...rest } = valid;
      const result = frontmatterSchema.safeParse(rest);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual([key]);
    }
  );

  it('accepts audience and pack', () => {
    const result = frontmatterSchema.safeParse({
      ...valid,
      audience: ['developer', 'pm'],
      pack: 'design',
    });
    expect(result.error?.issues[0]?.message).toBeUndefined();
  });

  it.each([
    ['audience', ['everyone']],
    ['audience', []],
    ['pack', 'eng'],
  ] as const)('rejects an unknown %s value', (key, value) => {
    const result = frontmatterSchema.safeParse({ ...valid, [key]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  it('accepts a one-line summary of at most 80 characters', () => {
    const summary = 'A full, step-by-step implementation plan';
    const result = frontmatterSchema.safeParse({ ...valid, summary });
    expect(result.error?.issues[0]?.message).toBeUndefined();
    expect(result.data?.summary).toBe(summary);
  });

  it('rejects a summary over 80 characters', () => {
    const result = frontmatterSchema.safeParse({
      ...valid,
      summary: 'x'.repeat(81),
    });
    expect(result.error?.issues[0]?.path).toEqual(['summary']);
  });

  it('rejects a summary that is only spaces', () => {
    const result = frontmatterSchema.safeParse({ ...valid, summary: '   ' });
    expect(result.error?.issues[0]?.path).toEqual(['summary']);
  });

  it("rejects modes without 'read-only'", () => {
    const result = frontmatterSchema.safeParse({ ...valid, modes: ['write'] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['modes']);
  });
});
