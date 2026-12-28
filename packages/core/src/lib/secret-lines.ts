/**
 * Which lines of a text look like a key or a password. Pure, with no process or
 * file access, so eval-harness can ask it before code goes into a prompt.
 */

/** Earlier rules win, so one line gets the most specific name. */
const CONTENT_RULES: { rule: string; pattern: RegExp }[] = [
  { rule: 'private-key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { rule: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    rule: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/,
  },
  { rule: 'anthropic-key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { rule: 'openai-key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  { rule: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}/ },
  { rule: 'slack-token', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { rule: 'clickup-token', pattern: /\bpk_[0-9]+_[A-Z0-9]{20,}/ },
  {
    rule: 'url-with-password',
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/i,
  },
  {
    rule: 'assigned-secret',
    pattern:
      /\b(?:password|passwd|secret|token|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i,
  },
];

/** Secret-looking lines in a text. Reports rule and line, never the value. */
export function findSecrets(content: string): { rule: string; line: number }[] {
  const found: { rule: string; line: number }[] = [];
  content.split('\n').forEach((text, index) => {
    const hit = CONTENT_RULES.find((r) => r.pattern.test(text));
    if (hit) found.push({ rule: hit.rule, line: index + 1 });
  });
  return found;
}
