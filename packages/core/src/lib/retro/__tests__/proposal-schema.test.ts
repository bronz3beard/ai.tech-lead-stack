import { pointerString } from '../proposal-schema';

type Parsed = { success: boolean; error?: { issues: { message: string }[] } };
const errors = (r: Parsed) =>
  r.success ? '' : r.error!.issues.map((i) => i.message).join('; ');

describe('pointerString (pointer-only text)', () => {
  it.each([
    ['an absolute path', '/etc/passwd', /absolute path/],
    ['the root path', '/', /absolute path/],
    ['a Windows drive root', 'C:\\', /absolute path/],
    ['a Windows path with /', 'C:/secret.txt', /absolute path/],
    ['a UNC path', '\\\\server\\share\\f', /absolute path/],
    ['a Windows absolute path', 'C:\\x\\y.ts', /absolute path/],
    ['a home path', 'edit ~/x', /home path/],
    ['a .. segment', 'a/../b.md', /\.\. segment/],
    ['a URL', 'see https://example.com/x', /URL/],
    ['an AWS key id', 'AKIAABCDEFGHIJKLMNOP', /secret/],
    ['ghp_', 'token ghp_abc', /secret/],
    ['github_pat_', 'github_pat_abc', /secret/],
    ['sk-', 'key sk-abc', /secret/],
    ['sk-ant-', 'key sk-ant-abc', /secret/],
    ['a PEM block', '-----BEGIN KEY', /secret/],
    ['a Slack token', 'xoxb-1', /secret/],
    ['empty text', '', /./],
    ['text over the limit', 'x'.repeat(41), /./],
  ])('rejects %s', (_name, text, message) => {
    expect(errors(pointerString(40).safeParse(text))).toMatch(message);
  });

  it.each([
    'docs/my notes.md',
    'Split risk-free type/test work from the gate change...',
    'scripts/retro/rules.mjs',
    'type / test',
  ])('accepts %j', (text) => {
    expect(errors(pointerString(80).safeParse(text))).toBe('');
  });
});
