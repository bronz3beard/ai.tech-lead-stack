import { expandAlias, type Manifest } from '../package-scripts';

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
