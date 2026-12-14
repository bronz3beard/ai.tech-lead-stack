import { ownersOf } from '../codeowners';

const path = '.ai/control-ladder.json';

describe('ownersOf', () => {
  it('reads the users on the exact path line, without the @', () => {
    const codeowners = `* @everyone\n/${path} @alice @bob # the ladder\n`;
    expect(ownersOf({ codeowners, path })).toEqual(['alice', 'bob']);
  });

  it('takes the last line for the path when it repeats', () => {
    const codeowners = `/${path} @alice\n/${path} @bob\n`;
    expect(ownersOf({ codeowners, path })).toEqual(['bob']);
  });

  it.each([
    ['only a glob covers the path', '* @alice\n/.ai/ @alice\n'],
    ['the line has no owners', `/${path}\n`],
    ['the line is commented out', `# /${path} @alice\n`],
  ])('throws when %s', (_, codeowners) => {
    expect(() => ownersOf({ codeowners, path })).toThrow(
      `CODEOWNERS has no owners on a /${path} line`
    );
  });

  it.each(['@org/team', 'alice@example.com'])(
    'throws for an owner that is not a user: %s',
    (owner) => {
      const codeowners = `/${path} @alice ${owner}\n`;
      expect(() => ownersOf({ codeowners, path })).toThrow('is not a user');
    }
  );
});
