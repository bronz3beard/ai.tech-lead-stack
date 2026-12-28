import type { Manifest } from '../package-scripts';
import { runnersOf, runsOf, stepRuns } from '../test-runs';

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
    ['mocha', ['./test/']],
    ['jest -t "adds one"', []],
    // The same flag takes a value for one of them and none for another.
    ['jest -w 2 src/unit', ['src/unit']],
    ['vitest -w tests', ['tests']],
    ['vitest watch --bail 1 tests', ['tests']],
    ['vitest run --globals tests', ['tests']],
    ["jest --globals '{}' src/unit", ['src/unit']],
    ['mocha -b -w -u tdd spec', ['spec']],
    ['mocha -r ts-node/register --globals app', ['./test/']],
    ['mocha -c -p spec', ['spec']],
    ['ava -v tests', ['tests']],
    ['ava -t tests', ['tests']],
    ['ava --tap tests', ['tests']],
    ['jest -e --updateSnapshot src/unit', ['src/unit']],
    ['jest --onlyChanged src/unit', ['src/unit']],
    ['node --test --test-only tests/', ['tests/']],
    ['node --test --experimental-loader ./load.mjs tests/', ['tests/']],
    // Every word up to the next flag is a value of these.
    ['jest --reporters default jest-junit --ci', []],
    ['jest --projects packages/a packages/b --ci', []],
    ['jest --roots lib test', []],
    ['jest --testPathIgnorePatterns e2e unit', []],
    ['jest --testPathPatterns unit e2e --ci', ['unit', 'e2e']],
    ['jest --coverageReporters text lcov', []],
    ['jest --coverageReporters text lcov --ci src/unit', ['src/unit']],
    // These stand alone, or take one word.
    ['vitest run --coverage.skipFull tests', ['tests']],
    ['vitest run --coverage.enabled tests', ['tests']],
    ['vitest run --coverage.reporter text tests', ['tests']],
    ['vitest --ui tests', ['tests']],
    ['vitest run --silent passed-only tests', ['tests']],
    ['vitest run --silent tests', ['tests']],
    ['vitest run --sequence.hooks list tests', ['tests']],
    ['vitest run --sequence.setupFiles list tests', ['tests']],
    ['vitest run --sequence.concurrent tests', ['tests']],
    ['jest --forceExit src/unit', ['src/unit']],
    ['jest --notifyMode always --notify src/unit', ['src/unit']],
    ['jest --noStackTrace --no-coverage src/unit', ['src/unit']],
    ['mocha --node-option inspect spec', ['spec']],
    ['ava --node-arguments inspect tests', ['tests']],
    ['mocha --diff --inline-diffs -S -C --fail-zero --delay spec', ['spec']],
    ['mocha --sort --invert spec', ['spec']],
    ['node --test --trace-event-categories v8 tests/', ['tests/']],
    ['node --test --allow-fs-read lib --trace-warnings tests/', ['tests/']],
    // The word may be a path, or the value of a flag that is not known.
    ['mocha --not-known spec', []],
  ])('gives the paths that %s names: %j', (run, paths) => {
    const repo = { manifests: [], shellTexts: new Map() };
    const { runners } = runsOf({ run, dir: '', sure: true }, repo);
    expect(runners.map((r) => r.tests.paths)).toEqual([paths]);
  });

  it.each([
    ['jest --reporters default jest-junit', false],
    ['jest --forceExit --coverageReporters text lcov', false],
    ['vitest run --coverage.skipFull --silent passed-only', false],
    ['mocha --not-known spec', true],
    ['vitest run -w --globals', false],
    ['mocha -u tdd', false],
    ['jest --onlyChanged', true],
    ['jest --projects packages/a packages/b', true],
    ['jest --testMatch "a" "b"', true],
    ['node --test --test-only', true],
    ['vitest -u all', true],
  ])('knows whether %s may leave tests out: %s', (run, isUnclear) => {
    const repo = { manifests: [], shellTexts: new Map() };
    const { runners } = runsOf({ run, dir: '', sure: true }, repo);
    expect(runners.map((r) => r.tests.isUnclear)).toEqual([isUnclear]);
  });
});

describe('stepRuns', () => {
  it('sees that mocha --dry-run runs no test', () => {
    const repo = { manifests: [], shellTexts: new Map() };
    const step = { run: 'mocha --dry-run', dir: '', sure: true };
    expect(stepRuns(step, 'test/a.test.ts', repo)).toBe('no');
  });

  /** `count` shell files that each call the next one from five folders. */
  const chain = (count: number) =>
    new Map(
      Array.from({ length: count }, (_, i) => [
        `s${i}.sh`,
        i === count - 1 ? 'npx jest' : `./s${i + 1}.sh\ncd d${i}\n`.repeat(5),
      ])
    );

  it.each([
    [4, 'yes'],
    [9, 'maybe'],
  ])('ends for %d shell files that multiply: %s', (count, expected) => {
    const repo = { manifests: [], shellTexts: chain(count) };
    const step = { run: 'npx jest\n./s0.sh', dir: '', sure: true };
    const { user } = process.cpuUsage();
    expect(stepRuns(step, 'a.test.ts', repo)).toBe(expected);
    expect(process.cpuUsage().user - user).toBeLessThan(3_000_000);
  });
});
