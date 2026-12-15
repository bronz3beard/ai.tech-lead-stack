import { modelPassSchema } from '../model-pass';

describe('modelPassSchema', () => {
  const pass = {
    schemaVersion: 1,
    touchpointId: 'x',
    promptSha256: 'a'.repeat(64),
    failureMode: 'One line.',
  };

  it.each([
    ['two lines', { failureMode: 'a\nb' }],
    ['a URL', { failureMode: 'see https://example.com' }],
    ['over 200 characters', { failureMode: 'x'.repeat(201) }],
    ['an unknown key', { note: 'x' }],
    ['a short hash', { promptSha256: 'abc' }],
  ])('rejects %s', (_label, patch) => {
    expect(modelPassSchema.safeParse({ ...pass, ...patch }).success).toBe(
      false
    );
  });

  it('accepts a valid pass', () => {
    expect(modelPassSchema.safeParse(pass).success).toBe(true);
  });
});
