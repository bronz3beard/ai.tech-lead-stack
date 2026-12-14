import {
  aliasCalls,
  aliasNames,
  entryFile,
  expandAlias,
  type Manifest,
  shellFiles,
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
});
