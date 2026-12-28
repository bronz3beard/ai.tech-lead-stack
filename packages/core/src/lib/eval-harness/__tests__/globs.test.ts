import { hookControls } from '../detect-gates';
import { globFits } from '../globs';
import { namesTest, runsOf } from '../test-runs';

/** Node tries each name that it stands for, and that takes minutes. */
const TOO_MANY = '{1..90000000}';

describe('globFits', () => {
  it.each([
    ['src/**', 'src/a/b.ts', true],
    ['src/*.ts', 'src/a/b.ts', false],
    ['**/?(*.)+(spec|test).[jt]s?(x)', 'src/a.test.ts', true],
    ['**/*.{test,spec}.?(c|m)[jt]s?(x)', 'src/a.spec.mts', true],
    // `+(a|b)` is tried once, so another path may fit it too.
    ['src/+(a|b).ts', 'src/c.ts', null],
    ['*(a|aa)*(a|aa)b', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaac', null],
    [TOO_MANY, 'src/a.ts', null],
    ['{a,b}'.repeat(30), 'src/a.ts', null],
    ['**/a/**/b/**/c/**/d/**/e', 'src/a.ts', null],
    ['a'.repeat(300), 'src/a.ts', null],
  ])('%s for %s: %s', (pattern, file, expected) => {
    expect(globFits(pattern, file)).toBe(expected);
  });
});

describe('a pattern that stands for too many names', () => {
  it('is not known to name a test', () => {
    const repo = { manifests: [], shellTexts: new Map() };
    const step = { run: `jest '${TOO_MANY}'`, dir: '', sure: true };
    const [runner] = runsOf(step, repo).runners;
    expect(namesTest({ runner, file: 'src/a.test.ts' })).toBeNull();
  });

  it('joins no hook', () => {
    const hook = {
      file: '.ai/hooks/a.json',
      id: 'a',
      action: 'block',
      diffContains: [TOO_MANY],
    };
    const touchpoints = [{ id: 'a', file: 'src/a.ts' }];
    const [control] = hookControls({ touchpoints, hooks: [hook] });
    expect(control.attachedTo).toEqual([]);
  });
});
