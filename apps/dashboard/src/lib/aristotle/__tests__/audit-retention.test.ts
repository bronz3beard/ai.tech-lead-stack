import { AuditVerdictSchema, buildAuditPrompt } from '../audit';
import { parseRetentionArgs, retentionCutoff } from '../retention';

describe('buildAuditPrompt', () => {
  it('labels each turn by who spoke, in order', () => {
    const prompt = buildAuditPrompt([
      { role: 'user', content: 'Why is it slow?' },
      { role: 'assistant', content: 'What did you measure?' },
    ]);

    expect(prompt).toContain('USER: Why is it slow?\n\nTUTOR: What did you measure?');
  });

  it('cuts the middle out of a very long turn and says how much', () => {
    const prompt = buildAuditPrompt([
      { role: 'assistant', content: `START${'x'.repeat(6000)}END` },
    ]);

    expect(prompt).toContain('START');
    expect(prompt).toContain('END');
    expect(prompt).toMatch(/\[\.\.\. \d+ characters cut \.\.\.\]/);
    expect(prompt.length).toBeLessThan(5000);
  });
});

describe('AuditVerdictSchema', () => {
  it('accepts only the three verdicts the page uses', () => {
    expect(
      AuditVerdictSchema.safeParse({ outcome: 'told', evidence: 'ok' }).success
    ).toBe(true);
    expect(
      AuditVerdictSchema.safeParse({ outcome: 'solved', evidence: 'ok' }).success
    ).toBe(false);
  });
});

describe('parseRetentionArgs', () => {
  it('only counts by default: deleting needs --apply', () => {
    expect(parseRetentionArgs(['--days', '90'])).toEqual({
      days: 90,
      apply: false,
    });
    expect(parseRetentionArgs(['--days', '90', '--apply']).apply).toBe(true);
  });

  it.each([[[]], [['--apply']], [['--days']], [['--days', '0']], [['--days', '1.5']], [['--days', 'all']]])(
    'refuses to run without a valid age: %j',
    (argv) => {
      expect(() => parseRetentionArgs(argv)).toThrow('--days');
    }
  );
});

describe('retentionCutoff', () => {
  it('is exactly that many days before now', () => {
    const now = new Date('2026-12-03T12:00:00Z');

    expect(retentionCutoff(30, now).toISOString()).toBe(
      '2026-11-03T12:00:00.000Z'
    );
  });
});
