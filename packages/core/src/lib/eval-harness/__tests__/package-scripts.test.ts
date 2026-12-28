import {
  aliasCalls,
  aliasNames,
  entryFile,
  expandAlias,
  type Manifest,
  shellFiles,
  wordsOf,
} from '../package-scripts';

const manifests: Manifest[] = [
  {
    dir: '',
    scripts: {
      test: 'pnpm -r test',
      'test:scripts': 'node --test scripts/__tests__/*.test.mjs',
      'validate:skills': 'bash scripts/validate-skills.sh',
      'reflexion:eval': 'pnpm --filter core run reflexion:eval',
    },
  },
  {
    dir: 'packages/core',
    scripts: {
      'reflexion:eval': 'tsx scripts/reflexion-eval.ts',
      both: 'npm run test:scripts && pnpm inner',
      inner: 'tsx scripts/inner.ts',
    },
  },
];

describe('expandAlias', () => {
  it('appends the scripts a step names, from the root and its own package', () => {
    expect(
      expandAlias({
        manifests,
        dir: 'packages/core',
        text: 'npm run test:scripts && pnpm inner',
      })
    ).toBe(
      'npm run test:scripts && pnpm inner\nnode --test scripts/__tests__/*.test.mjs\ntsx scripts/inner.ts'
    );
  });

  it('expands one level only and ignores flags and unknown names', () => {
    expect(
      expandAlias({
        manifests,
        dir: '',
        text: 'pnpm run both; pnpm --filter x',
      })
    ).toBe('pnpm run both; pnpm --filter x');
    expect(
      expandAlias({ manifests, dir: 'packages/core', text: 'pnpm run both' })
    ).toBe('pnpm run both\nnpm run test:scripts && pnpm inner');
  });
});

describe('entryFile', () => {
  it.each([
    [
      'tsx scripts/reflexion-eval.ts',
      'packages/core',
      'packages/core/scripts/reflexion-eval.ts',
    ],
    ['node --env-file=.env ./x/run.mjs --flag', '', 'x/run.mjs'],
    ['FOO=1 tsx ../core/s.ts', 'apps/web', 'apps/core/s.ts'],
  ])('%s in %j ⇒ %s', (text, dir, expected) => {
    expect(entryFile({ dir, text })).toBe(expected);
  });

  it.each([
    ['a glob', 'node --test scripts/__tests__/*.test.mjs'],
    ['no runner', 'pnpm --filter core run reflexion:eval'],
    ['a path above the root', 'tsx ../../../x.ts'],
  ])('gives null for %s', (_label, text) => {
    expect(entryFile({ dir: 'packages/core', text })).toBeNull();
  });
});

describe('shellFiles', () => {
  it('lists the .sh files a script runs with bash or sh', () => {
    expect(
      shellFiles({
        dir: '',
        text: 'bash scripts/a.sh && sh ./b.sh x; echo c.sh',
      })
    ).toEqual(['b.sh', 'scripts/a.sh']);
  });

  it.each<[string, string[]]>([
    ['./a.sh --x', ['p/a.sh']],
    ['for f in *; do bash "a.sh" "$f"; done', ['p/a.sh']],
    ['cd tools && sh a.sh', ['p/a.sh', 'p/tools/a.sh']],
    ['cat a.sh; echo a.sh', []],
    ['sudo -E ./a.sh', ['p/a.sh']],
    ['X=1 Y="2 3" bash a.sh', ['p/a.sh']],
    ['cross-env X=1 bash a.sh', ['p/a.sh']],
    ['npx --yes bash a.sh', ['p/a.sh']],
    ['pnpm exec bash a.sh', ['p/a.sh']],
    ['if ! bash a.sh; then ./b.sh; fi', ['p/a.sh', 'p/b.sh']],
    [
      'case "$1" in\n  a) bash a.sh ;;\n  b|c) ./b.sh ;;\nesac',
      ['p/a.sh', 'p/b.sh'],
    ],
    ['run() { bash a.sh; }', ['p/a.sh']],
    ['out=$(./a.sh)', ['p/a.sh']],
    ['bash "$ROOT"/a.sh', ['p/a.sh']],
    ['/bin/bash -eo pipefail a.sh b.sh', ['p/a.sh']],
    ['bash -c "./a.sh --x"', ['p/a.sh']],
    ['bash \\\n  a.sh', ['p/a.sh']],
    ['# not run \\\nbash a.sh', ['p/a.sh']],
    ['bash run.js a.sh', []],
    ['bash -n a.sh', []],
    ['bash -o noexec a.sh', []],
    ['shellcheck \\\n  a.sh', []],
    ['shellcheck -s bash a.sh', []],
    ['shellcheck -- a.sh', []],
    ['shellcheck $(pwd)/a.sh', []],
    ['git diff . a.sh', []],
  ])('lists the files of %s', (text, expected) => {
    expect(shellFiles({ dir: 'p', text })).toEqual(expected);
  });

  it('also looks in the folder of the shell file that has the call', () => {
    const files = (text: string) =>
      shellFiles({ dir: 'p', text, from: 'p/scripts/v.sh' });
    expect(files('source "$HERE/a.sh"')).toEqual([
      'a.sh',
      'p/a.sh',
      'p/scripts/a.sh',
    ]);
    expect(files('. "$(dirname "${BASH_SOURCE[0]}")/../a.sh"')).toEqual([
      'a.sh',
      'p/a.sh',
    ]);
  });

  it('stays fast on one long line of calls', () => {
    // prettier-ignore
    const parts = ['bash ', 'cd a ', 'cd a;b.sh;', '$(dirname ', '\\\n', 'X=1 ', 'a) ', 'a()', '"', 'bash -c ', '--ignore ', ' '];
    for (const part of parts) {
      const { user } = process.cpuUsage();
      shellFiles({ dir: '', text: part.repeat(100_000), from: 'x/v.sh' });
      // The time of this process, so that a busy machine does not count.
      expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
    }
  });
});

describe('wordsOf', () => {
  it.each<[string, string[]]>([
    ['x --ignore a b', ['x', 'b']],
    ['x --exclude-dir=a --ignore-path "c" b', ['x', 'b']],
    ['x --ignorePatterns a \\\n b', ['x', 'b']],
    ['x --ignore-unknown b', ['x', '--ignore-unknown', 'b']],
    ['x --no-ignore b', ['x', '--no-ignore', 'b']],
  ])('%s', (text, expected) => {
    expect(wordsOf(text)).toEqual(expected);
  });
});

describe('aliasNames', () => {
  it.each([
    ['pnpm --filter docs run validate:prompts', ['validate:prompts']],
    ['pnpm -F docs --silent check', ['check']],
    ['npm --prefix=x run a && yarn b; pnpm -r test', ['a', 'b', 'test']],
    ['pnpm --filter x', []],
    ['pnpm exec tsc', []],
  ])('%s ⇒ %j', (text, expected) => {
    expect(aliasNames(text)).toEqual(expected);
  });
});

describe('aliasCalls', () => {
  it('records the package a --filter or -F selects', () => {
    expect(
      aliasCalls('pnpm --filter=docs run v && npm run w; pnpm -F ./tools lint')
    ).toEqual([
      { name: 'v', filter: 'docs' },
      { name: 'w', filter: null },
      { name: 'lint', filter: './tools' },
    ]);
  });

  // prettier-ignore
  it.each<[string, object[]]>([
    ['npm test -w "@me/a"', [{ name: 'test', filter: '@me/a' }]],
    ['yarn workspace a test', [{ name: 'test', filter: 'a' }]],
    ['npm test --workspaces', [{ name: 'test', filter: null, isAll: true }]],
    ['pnpm -r run test', [{ name: 'test', filter: null, isAll: true }]],
    ['yarn workspaces foreach -A run test', [{ name: 'test', filter: null, isAll: true }]],
    ['npm --prefix a test', [{ name: 'test', filter: null, folder: 'a' }]],
    ['cd a && pnpm -C ./b test; npm test', [{ name: 'test', filter: null, folder: 'a/b' }, { name: 'test', filter: null, folder: 'a' }]],
    ['(cd a && npm test)\nnpm run b', [{ name: 'test', filter: null, folder: 'a' }, { name: 'b', filter: null }]],
    ['cd $GITHUB_WORKSPACE/a\nnpm test', [{ name: 'test', filter: null, folder: 'a' }]],
    ['cd "$DIR" && npm test', [{ name: 'test', filter: null, folder: null }]],
    ['cd .. && npm test', [{ name: 'test', filter: null, folder: '..' }]],
    ["sh -c 'npm test'", [{ name: 'test', filter: null }]],
    ['npm test -- -w a', [{ name: 'test', filter: null }]],
    ['pnpm -w test', [{ name: 'test', filter: null }]],
    ['pnpm --filter ${{ matrix.a }} test', [{ name: 'test', filter: '$X' }]],
  ])('reads the place of %s', (text, expected) => {
    expect(aliasCalls(text)).toEqual(expected);
  });

  it('stays fast on one long line', () => {
    for (const part of [
      'npm ',
      'npm test ',
      'npm -w a ',
      'cd a ',
      '(cd a ',
      '${{ ',
    ]) {
      const { user } = process.cpuUsage();
      aliasCalls(part.repeat(100_000));
      // The time of this process, so that a busy machine does not count.
      expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
    }
  });
});
