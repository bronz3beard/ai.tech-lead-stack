import { gapText } from '../gap-text';

describe('gapText', () => {
  it('gives the plan example', () => {
    expect(
      gapText({ cls: 'structured-output', requirement: 'CL-TYPE' }).failureMode
    ).toBe(
      'Model output that does not match the expected shape reaches the caller unvalidated.'
    );
  });

  it('throws for a pair without text', () => {
    expect(() => gapText({ cls: 'prompt', requirement: 'CL-JUDGE' })).toThrow(
      'no gap text for prompt CL-JUDGE'
    );
  });
});
