import { evalRuns } from '../eval-runs';

/** The files that the script `eval` of `packages/core` runs. */
const entries = (text: string) =>
  evalRuns({
    manifests: [
      { dir: '', scripts: {} },
      { dir: 'packages/core', scripts: { eval: text, 'x:eval': 'jest' } },
    ],
    tests: ['evals/a.test.ts', 'packages/core/evals/a.test.ts'],
  }).flatMap((run) => run.entries);

it.each<[string, string[]]>([
  ['tsx scripts/a.ts', ['packages/core/scripts/a.ts']],
  ['node --env-file=.env ./x/run.mjs --flag', ['packages/core/x/run.mjs']],
  ['FOO=1 tsx ../web/s.ts', ['packages/web/s.ts']],
  ['tsx b.ts && tsx a.ts', ['packages/core/a.ts', 'packages/core/b.ts']],
  ['jest evals', ['packages/core/evals/a.test.ts']],
  ['doppler run -- tsx a.ts', ['packages/core/a.ts']],
])('%s runs %j', (text, expected) => {
  expect(entries(text)).toEqual(expected);
});

it.each([
  ['a text', 'node -e "run()"'],
  ['a pattern', 'tsx scripts/*.ts'],
  ['a variable', 'tsx $FILE'],
  ['a shell file that was not read', './a.sh'],
  ['another program', 'promptfoo eval -c a.ts'],
  ['a program that need not run it', 'watcher tsx a.ts'],
  ['a file above the repository', 'tsx ../../../x.ts'],
  ['a folder in a variable', 'cd $DIR && tsx a.ts'],
  ['all tests', 'jest'],
  ['tests in another folder', 'jest e2e'],
  ['a list of the tests', 'jest --listTests evals'],
])('names no file for %s', (_label, text) => {
  expect(entries(text)).toEqual([]);
});
