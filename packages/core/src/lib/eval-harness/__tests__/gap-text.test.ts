import { gapText } from '../gap-text';

describe('gapText', () => {
  it('gives the plan example', () => {
    expect(
      gapText({ cls: 'structured-output', requirement: 'CL-TYPE' }).failureMode
    ).toBe(
      'Model output that does not match the expected shape reaches the caller unvalidated.'
    );
  });

  it('covers the other code classes', () => {
    expect(
      gapText({ cls: 'text-generation', requirement: 'CL-JUDGE' })
        .cheapestControl
    ).toMatch(/calibrate/);
    expect(
      gapText({ cls: 'mcp-tool-surface', requirement: 'CL-CAPABILITY' })
        .failureMode
    ).toMatch(/client/);
  });

  it('gives LR7 text for any class', () => {
    const text = gapText({ cls: 'agent-cli', requirement: 'LR7-retry' });
    expect(text.failureMode).toMatch(/retried once/);
    expect(text.effort).toBe('S');
  });

  it('throws for a pair without text', () => {
    expect(() => gapText({ cls: 'prompt', requirement: 'CL-JUDGE' })).toThrow(
      'no gap text for prompt CL-JUDGE'
    );
  });
});
