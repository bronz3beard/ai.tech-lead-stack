import { parseSource } from '../ast';
import { parseWorkflow } from '../detect-gates';
import { testNameNotes } from '../test-names';

const CI = 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm test\n';

/** The notes for `touchpoint` from the test files in `tests`. */
const notes = ({
  tests,
  code = {},
  touchpoint = { id: 'a', file: '.ai/skills/a.md', class: 'prompt' as const },
  ci = CI,
}: {
  tests: Record<string, string>;
  code?: Record<string, string>;
  touchpoint?: Parameters<typeof testNameNotes>[0]['touchpoints'][number];
  ci?: string;
}) => {
  const files = Object.entries({ ...tests, ...code }).map(([path, text]) =>
    parseSource({ path, text })
  );
  return testNameNotes({
    touchpoints: [touchpoint],
    tests: Object.keys(tests),
    sources: new Map(files.map((sf) => [sf.fileName, sf])),
    mocks: new Map(),
    workflows: [parseWorkflow({ file: 'ci.yml', text: ci })],
    manifests: [
      {
        dir: '',
        scripts: { test: 'jest' },
        packages: ['@acme/tools', 'tools'],
      },
    ],
  }).map((n) => `${n.rung} ${n.state} ${n.evidence}`);
};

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

describe('a test that starts a program', () => {
  const STARTS = "import { spawnSync } from 'node:child_process';\n";
  const code = {
    'src/server/index.ts': "import '../tools';",
    'src/tools.ts': '',
    'lib/tools.mjs': '',
  };
  const gate = (file: string, text: string, ci?: string) =>
    notes({
      tests: { 'test/a.test.ts': text },
      code,
      touchpoint: { id: 't', file, class: 'mcp-tool-surface' },
      ci,
    });
  const NOTE = ['CL-GATE unknown test/a.test.ts'];

  it.each<[string, string, string, string[]]>([
    [
      'a bundle with its name',
      'src/server/index.ts',
      "spawnSync('node', ['dist/server.mjs'])",
      NOTE,
    ],
    [
      'a bundle in its folder',
      'src/server/index.ts',
      "run('dist/server/index.js')",
      NOTE,
    ],
    [
      'a command line',
      'src/server/index.ts',
      "run('node dist/server.mjs --x')",
      NOTE,
    ],
    [
      'what the program imports',
      'src/tools.ts',
      "run('dist/server.mjs')",
      NOTE,
    ],
    [
      'the file itself, from the root',
      'lib/tools.mjs',
      "run('node', 'lib/tools.mjs')",
      NOTE,
    ],
    ['that file only', 'src/tools.ts', "run('node', 'lib/tools.mjs')", []],
    [
      'a file from its own folder',
      'lib/tools.mjs',
      "join(dir, '..', 'lib', 'tools.mjs')",
      NOTE,
    ],
    [
      'that one only',
      'src/tools.ts',
      "join(dir, '..', 'lib', 'tools.mjs')",
      [],
    ],
    ['another program', 'src/server/index.ts', "run('dist/other.mjs')", []],
    [
      'a bundle named by its folder alone',
      'src/server/index.ts',
      "run('dist/index.js')",
      [],
    ],
  ])('%s', (_label, file, text, expected) => {
    expect(gate(file, STARTS + text)).toEqual(expected);
  });

  it('takes a required child_process, and nothing without one', () => {
    const text = "run('dist/server.mjs');";
    const start = "const { spawn } = require('child_process');\n";
    expect(gate('src/server/index.ts', start + text)).toEqual(NOTE);
    expect(gate('src/server/index.ts', text)).toEqual([]);
  });

  it('stays fast on a test that names very many programs', () => {
    const text = `${STARTS}${"run('lib/tools.mjs');run('dist/x.mjs');".repeat(26_000)}`;
    const started = process.cpuUsage();
    expect(gate('lib/tools.mjs', text)).toEqual(NOTE);
    const { user, system } = process.cpuUsage(started);
    // Not the time on the clock: other programs may keep the machine busy.
    expect((user + system) / 1000).toBeLessThan(2_000);
  });

  it('gives no note when no pull request runs the test', () => {
    const push = CI.replace('pull_request', 'push');
    const text = `${STARTS}run('dist/server.mjs');`;
    expect(gate('src/server/index.ts', text, push)).toEqual([]);
  });
});

describe('a test that imports in a way the import graph does not follow', () => {
  const code = {
    'src/server/index.ts': "import '../tools';",
    'src/tools.ts': '',
    'src/a.service.ts': '',
  };
  const NOTE = ['CL-GATE unknown test/a.test.ts'];

  it.each<[string, string, string, string[]]>([
    ['@/ and a folder', 'src/server/index.ts', "import '@/server';", NOTE],
    [
      '~/ and an index',
      'src/server/index.ts',
      "import '~/server/index';",
      NOTE,
    ],
    ['# and a dotted name', 'src/a.service.ts', "import '#a.service';", NOTE],
    ['an extension', 'src/a.service.ts', "import '@/a.service.js';", NOTE],
    ['what that file imports', 'src/tools.ts', "import '@/server';", NOTE],
    ['a required file', 'src/tools.ts', "require('../src/tools');", NOTE],
    ['an alias with a name', 'src/tools.ts', "import '@app/tools';", NOTE],
    ['a folder as alias', 'src/tools.ts', "import 'src/tools';", NOTE],
    ['a scoped package', 'src/tools.ts', "import '@acme/tools';", []],
    ['a required package', 'src/tools.ts', "require('tools');", []],
    ['another file', 'src/tools.ts', "import '@/other';", []],
  ])('%s', (_label, file, text, expected) => {
    expect(
      notes({
        tests: { 'test/a.test.ts': text },
        code,
        touchpoint: { id: 't', file, class: 'mcp-tool-surface' },
      })
    ).toEqual(expected);
  });
});
