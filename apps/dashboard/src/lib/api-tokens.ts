import { createHash, randomBytes } from 'node:crypto';

/** Every agent token starts with this, so a leaked one is easy to recognise and scan for. */
export const API_TOKEN_PREFIX = 'tls_';

/** Characters of the token kept in the clear (`ApiToken.prefix`) to tell tokens apart in the list. */
const DISPLAY_PREFIX_LENGTH = 12;

/**
 * SHA-256 hex of a token: the only form the database stores. A plain fast hash is
 * right here because tokens carry 256 random bits, so there is nothing to
 * brute-force, and a slow hash would only delay every agent call.
 */
export function hashApiToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** A new token. Show `token` to its user once and store only `tokenHash` and `prefix`. */
export function generateApiToken(): { token: string; tokenHash: string; prefix: string } {
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return { token, tokenHash: hashApiToken(token), prefix: token.slice(0, DISPLAY_PREFIX_LENGTH) };
}
