import { parseSource } from '../ast';
import { evalDoubts, evalRuns, runsEval } from '../eval-runs';
import { settingsOf } from '../test-settings';
import { isEvalFile } from '../walk';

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

it('knows with which settings a runner runs an eval', () => {
  const file = 'evals/a.test.ts';
  const own = 'evals/vitest.config.ts';
  const sources = new Map(
    [own, 'vitest.config.ts', file].map((path) => [
      path,
      parseSource({ path, text: "export default {};\nit('x', () => ask());" }),
    ])
  );
  const manifests = [
    {
      dir: '',
      scripts: {
        eval: `vitest run evals -c ${own}`,
        'eval:all': 'vitest run evals',
        'eval:jest': 'jest evals',
      },
      settings: { jest: { testTimeout: 1 } },
    },
  ];
  const settings = settingsOf({ sources, manifests, texts: [] });
  const runs = evalRuns({ manifests, sources, tests: [file], settings });
  expect(
    runs.map((run) => run.settings?.get(file)?.map((sf) => sf.fileName))
  ).toEqual([[own], ['vitest.config.ts'], ['settings.js']]);
});

it.each([
  ['evals/run.ts', true],
  ['packages/x/evaluations/a.ts', true],
  ['src/chat.eval.ts', true],
  ['scripts/run-evals.mjs', true],
  ['scripts/chatEval.ts', true],
  ['src/evaluate.ts', true],
  ['src/eval-harness/run.ts', false],
  ['src/medieval.ts', false],
  ['src/evaluator.ts', false],
  ['src/retrieval/run.ts', false],
])('the name of %s says that it is an eval: %s', (file, expected) => {
  expect(isEvalFile(file)).toBe(expected);
});

it.each([
  ['eval:\n\tnpx tsx run.ts\n', true],
  ['run:\n\tnpx promptfoo eval -c x.yaml\n', true],
  ['run:\n\tnpm run eval\n', true],
  ['run:\n\tnpx evalite\n', true],
  ['run:\n\tpython evals/run.py\n', true],
  ['# eval: later\n', false],
  ['$(eval NAME := a)\n', false],
  ['run:\n\teval "$$(ssh-agent)"\n', false],
  ['{ "rules": ["no-eval"] }', false],
  ['retrieval:\n\tnpx tsx evaluator.ts\n', false],
])('the text %j runs an eval: %s', (text, expected) => {
  expect(runsEval(text)).toBe(expected);
});

describe('evalDoubts', () => {
  /** What is in doubt when the root has these scripts and files. */
  const doubts = (
    scripts: Record<string, string>,
    files: Record<string, string> = {}
  ) => {
    const sources = new Map(
      Object.entries(files).map(([path, text]) => [
        path,
        parseSource({ path, text }),
      ])
    );
    const tests = Object.keys(files).filter((f) => f.includes('.test.'));
    const repository = { manifests: [{ dir: '', scripts }], sources, tests };
    const evals = evalRuns(repository);
    return evalDoubts({ evals, ...repository })
      .filter(({ files: own }) => own === null || own.length > 0)
      .map((d) => `${d.evidence}: ${d.files?.join(' ') ?? 'any'}`);
  };

  it.each<[string, Record<string, string>, string[]]>([
    ['a file it runs', { eval: 'tsx a.ts' }, ['a.ts: a.ts']],
    [
      'a file that need not run',
      { eval: 'watcher tsx a.ts' },
      ['"eval" package.json: a.ts'],
    ],
    [
      'an argument',
      { eval: 'tsx a.ts b.ts --x' },
      ['a.ts: a.ts', '"eval" package.json: b.ts'],
    ],
    [
      'a file in a folder of a variable',
      { eval: 'cd "$DIR" && tsx a.ts && tsx $ROOT/b.ts' },
      ['"eval" package.json: a.ts b.ts'],
    ],
    ['a program', { eval: 'x-run' }, ['"eval" package.json: any']],
    [
      'a shell without a file',
      { eval: 'bash $X' },
      ['"eval" package.json: any'],
    ],
    ['an install', { eval: 'npm ci && . ./.env && bash -c "echo a"' }, []],
    ['a word that is the value of a flag', { b: 'webpack --devtool eval' }, []],
    [
      'an argument of a script with another key',
      { b: 'x eval' },
      ['"b" package.json: any'],
    ],
  ])('%s', (_label, scripts, expected) => {
    expect(doubts(scripts, { 'a.ts': '', 'b.ts': '' })).toEqual(expected);
  });

  it('counts a file by its name, but not a test of an eval, nor one that a script says is none', () => {
    const files = { 'x.eval.ts': '', 'y-eval.ts': '', 'y-eval.test.ts': '' };
    const found = ['x.eval.ts: x.eval.ts', 'y-eval.ts: y-eval.ts'];
    expect(doubts({}, files)).toEqual(found);
    expect(doubts({ eval: 'echo todo' }, files)).toEqual([]);
    expect(doubts({ eval: 'echo todo', evals: 'x' }, files)).toEqual([
      '"evals" package.json: any',
      ...found,
    ]);
  });
});
