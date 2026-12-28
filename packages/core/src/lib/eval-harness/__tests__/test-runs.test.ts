import type { Manifest } from '../package-scripts';
import { runnersOf } from '../test-runs';

const manifests: Manifest[] = [
  { dir: '', scripts: { test: 'mocha', 'test:scripts': 'eslint .' } },
  { dir: 'packages/a', scripts: { test: 'vitest run' } },
];

describe('runnersOf', () => {
  it.each([
    ['npx jest --ci', ['jest']],
    ['node --test scripts/x.test.mjs', ['node --test']],
    ['pnpm -r test', ['vitest']],
    ["sh -c 'npm test'", ['mocha']],
    ['pnpm run test:scripts', []],
    ['npm run jest-config', []],
  ])('%s ⇒ %s', (run, expected) => {
    const repo = { manifests, shellTexts: new Map() };
    expect(runnersOf({ run, dir: '', sure: true }, repo)).toEqual(expected);
  });
});
