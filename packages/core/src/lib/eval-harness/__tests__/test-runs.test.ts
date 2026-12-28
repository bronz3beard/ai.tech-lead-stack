import type { Manifest } from '../package-scripts';
import { runnersOf, runsOf } from '../test-runs';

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

describe('runsOf', () => {
  it.each([
    ['jest --ci', []],
    ['node --test tests/', ['tests/']],
    ["tsc -p . && node --import tsx --test 'test/**/*.js'", ['test/**/*.js']],
    ['NODE_ENV=test jest --coverage src/unit --ci', ['src/unit']],
    ['jest --testPathPattern=unit --maxWorkers 2', ['unit']],
    ['vitest run --dir tests --reporter verbose', ['tests']],
    ['mocha', ['test']],
    ['jest -t "adds one"', []],
  ])('gives the paths that %s names: %j', (run, paths) => {
    const repo = { manifests: [], shellTexts: new Map() };
    const { runners } = runsOf({ run, dir: '', sure: true }, repo);
    expect(runners.map((r) => r.tests.paths)).toEqual([paths]);
  });
});
