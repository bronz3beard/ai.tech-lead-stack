/**
 * @jest-environment node
 */
import { API_TOKEN_PREFIX, generateApiToken, hashApiToken } from '../api-tokens';

describe('agent API tokens', () => {
  it('generates a tls_ token carrying 32 random bytes', () => {
    const { token } = generateApiToken();

    expect(token.startsWith(API_TOKEN_PREFIX)).toBe(true);
    expect(Buffer.from(token.slice(API_TOKEN_PREFIX.length), 'base64url')).toHaveLength(32);
  });

  it('never generates the same token twice', () => {
    const tokens = new Set(Array.from({ length: 100 }, () => generateApiToken().token));

    expect(tokens.size).toBe(100);
  });

  it('stores the SHA-256 hash of the token, never the token', () => {
    const { token, tokenHash } = generateApiToken();

    expect(tokenHash).toBe(hashApiToken(token));
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).not.toContain(token.slice(API_TOKEN_PREFIX.length));
  });

  it('keeps only the first 12 characters in the clear', () => {
    const { token, prefix } = generateApiToken();

    expect(prefix).toBe(token.slice(0, 12));
  });
});
