import { parseSource } from '../ast';
import { parseWorkflow } from '../detect-gates';
import { testNameNotes } from '../test-names';

const CI = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n';

/** The notes for `touchpoint` from the test files in `tests`. */
const notes = ({
  tests,
  touchpoint = { id: 'a', file: '.ai/skills/a.md', class: 'prompt' as const },
  ci = CI,
}: {
  tests: Record<string, string>;
  touchpoint?: Parameters<typeof testNameNotes>[0]['touchpoints'][number];
  ci?: string;
}) =>
  testNameNotes({
    touchpoints: [touchpoint],
    tests: Object.keys(tests),
    sources: new Map(
      Object.entries(tests).map(([path, text]) => [
        path,
        parseSource({ path, text }),
      ])
    ),
    workflows: [parseWorkflow({ file: 'ci.yml', text: ci })],
    manifests: [{ dir: '', scripts: { test: 'jest' } }],
  }).map((n) => `${n.rung} ${n.state} ${n.evidence}`);

describe('a test that names a prompt folder', () => {
  const BOTH = ['CL-TYPE unknown a.test.ts', 'CL-GATE unknown a.test.ts'];
  it.each<[string, string, string[]]>([
    ['in one string', "read('.ai/skills/x');", BOTH],
    ['in parts of one call', "join(root, '.ai', 'skills');", BOTH],
    ['this prompt', "read('.ai/skills/a.md');", BOTH],
    ['in parts that are apart', "join(x, '.ai'); go('skills');", []],
    ['another prompt', "read('.ai/skills/b.md');", []],
  ])('%s', (_label, text, expected) => {
    expect(notes({ tests: { 'a.test.ts': text } })).toEqual(expected);
  });

  it('keeps the gate gap when no pull request runs the tests', () => {
    const tests = { 'a.test.ts': "read('.ai/skills');" };
    for (const ci of [
      CI.replace('pull_request', 'push'),
      CI.replace('test', 'ci'),
    ])
      expect(notes({ tests, ci })).toEqual(BOTH.slice(0, 1));
  });
});
