import { evalDoubts, evalRuns } from '../eval-runs';

/** `count` package scripts: each builds something and calls the next one, and the
 * last one runs `last`. */
const scriptsOf = (name: string, count: number, last: string) => [
  {
    dir: '',
    scripts: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `${name}${i}`,
        i === count - 1
          ? last
          : `node build-${i}.mjs && npm run ${name}${i + 1}`,
      ])
    ),
  },
];
const doubtsOf = (manifests: ReturnType<typeof scriptsOf>) =>
  evalDoubts({ evals: evalRuns({ manifests }), manifests });

describe('package scripts that call each other', () => {
  it('names each one that leads to something like an eval', () => {
    expect(
      doubtsOf(scriptsOf('part', 3, 'evalite')).map((d) => d.evidence)
    ).toEqual(
      ['part0', 'part1', 'part2'].map((key) => `"${key}" package.json`)
    );
  });

  it.each(['part', 'eval:part'])(
    'reads each of 1,000 once: %s',
    (name) => {
      const { user } = process.cpuUsage();
      doubtsOf(scriptsOf(name, 1_000, 'tsc'));
      expect(process.cpuUsage().user - user).toBeLessThan(12_000_000);
    },
    120_000
  );
});
