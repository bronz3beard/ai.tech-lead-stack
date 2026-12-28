import { parseSource } from '../ast';
import {
  checkProgramNotes,
  ciGateControls,
  hookControls,
  parseHook,
  parseWorkflow,
  runsOn,
} from '../detect-gates';
import type { Manifest } from '../package-scripts';

describe('parseWorkflow', () => {
  it.each([
    ['a map', 'on:\n  pull_request:\n    branches: [main]\n  push:', true],
    ['a list', 'on: [push, pull_request]', true],
    ['a string', 'on: pull_request', true],
    ['push only', 'on:\n  push:', false],
  ])('reads the pull_request trigger from %s', (_label, on, expected) => {
    const text = `${on}\njobs:\n  a:\n    steps:\n      - run: pnpm test\n      - uses: x\n  b:\n    steps:\n      - run: |\n          npm run lint`;
    expect(parseWorkflow({ file: '.github/workflows/ci.yml', text })).toEqual({
      file: '.github/workflows/ci.yml',
      pullRequest: expected,
      runs: ['pnpm test', 'npm run lint\n'],
      steps: ['pnpm test', 'npm run lint\n'].map((run) => ({
        run,
        dir: '',
        sure: true,
      })),
      unread: expected ? ['x'] : [],
    });
  });

  it('knows the setup actions of other languages, and no action that runs more', () => {
    const unread = (...uses: string[]) => {
      const steps = uses.map((u) => `      - uses: ${u}\n`).join('');
      const text = `on: pull_request\njobs:\n  t:\n    steps:\n${steps}      - run: rubocop\n`;
      const wf = parseWorkflow({ file: 'ci.yml', text });
      return 'error' in wf ? wf.error : wf.unread;
    };
    expect(
      unread(
        'ruby/setup-ruby@v1',
        'shivammathur/setup-php@v2',
        'ramsey/composer-install@v3',
        'dtolnay/rust-toolchain@stable',
        'actions-rust-lang/setup-rust-toolchain@v1',
        'Swatinem/rust-cache@v2',
        'gradle/actions/setup-gradle@v4',
        'gradle/actions/wrapper-validation@v4',
        'erlef/setup-beam@v1',
        'dart-lang/setup-dart@v1',
        'subosito/flutter-action@v2',
        'swift-actions/setup-swift@v2',
        'golangci/golangci-lint-action@v8'
      )
    ).toEqual([]);
    const others = [
      'gradle/gradle-build-action@v3',
      'docker/build-push-action@v6',
      'ruby/setup-ruby-tests@v1',
      // This one runs Gradle with the tasks it is given.
      'gradle/actions/setup-gradle@v3\n        with:\n          arguments: test',
    ];
    expect(unread(...others)).toEqual(others.map((u) => u.split('\n')[0]));
  });

  it('reports a file that is not a workflow', () => {
    expect(parseWorkflow({ file: 'w.yml', text: 'a: [' })).toMatchObject({
      file: 'w.yml',
      error: expect.stringMatching(/./),
    });
  });
});

describe('runsOn', () => {
  const when = (trigger: string, file = 'packages/a/src/ask.ts') =>
    runsOn(
      parseWorkflow({
        file: 'ci.yml',
        text: `on:\n  pull_request: ${trigger}\njobs: {}\n`,
      }),
      file
    );

  it.each([
    '',
    '{}',
    '{ types: [opened, synchronize, reopened, ready_for_review] }',
    '{ branches: [main] }',
    "{ branches: ['release/**', 'v[0-9]+', master] }",
    "{ branches: '**' }",
    '{ branches-ignore: [gh-pages] }',
    "{ paths: ['packages/a/**'] }",
    "{ paths: ['**.ts'] }",
    "{ paths: ['docs/**', '**/*.ts'] }",
    "{ paths: ['**', '!docs/**'] }",
    "{ paths-ignore: ['docs/**', '**.md'] }",
  ])('always, for a change of the file: %s', (trigger) => {
    expect(when(trigger)).toBe('always');
  });
  it.each([
    '{ types: [closed] }',
    "{ paths: ['packages/b/**'] }",
    "{ paths: ['src/*.ts'] }",
    "{ paths: ['packages/*.ts'] }",
    "{ paths: ['**', '!packages/a/**'] }",
    "{ paths-ignore: ['packages/**'] }",
  ])('never: %s', (trigger) => {
    expect(when(trigger)).toBe('never');
  });
  it.each([
    // Not for each new commit, or only on demand.
    '{ types: [opened] }',
    '{ types: labeled }',
    // Which branch pull requests go to is not in the files.
    "{ branches: ['release/**'] }",
    "{ branches: ['**', '!main'] }",
    '{ branches-ignore: [main] }',
    // Signs of a pattern that are not read here.
    "{ paths: ['packages/[ab]/**'] }",
    "{ paths-ignore: ['packages/a?/**'] }",
  ])('maybe: %s', (trigger) => {
    expect(when(trigger)).toBe('maybe');
  });
  it('stays fast on hostile filters', () => {
    const long = 'a'.repeat(4_000);
    const lists = [
      ["'" + 'a**'.repeat(300_000) + "b'"],
      ["'" + '*'.repeat(1_000_000) + "'"],
      ["'a**a**a**b'"],
      Array<string>(100_000).fill("'a**a*b'"),
    ];
    for (const list of lists)
      for (const key of ['paths', 'paths-ignore', 'branches']) {
        const { user } = process.cpuUsage();
        when(`{ ${key}: [${list.join(',')}] }`, long);
        // The time of this process, so that a busy machine does not count.
        expect(process.cpuUsage().user - user).toBeLessThan(8_000_000);
      }
  }, 60_000);
});

describe('parseHook', () => {
  it('reads the id, action and diffContains globs, ignoring other keys', () => {
    const text = JSON.stringify({
      id: 'protected-paths',
      action: 'require-human-approve',
      appliesToPhase: ['build'],
      condition: { diffContains: ['**/auth/**'] },
    });
    expect(parseHook({ file: '.ai/hooks/p.json', text })).toEqual({
      file: '.ai/hooks/p.json',
      id: 'protected-paths',
      action: 'require-human-approve',
      diffContains: ['**/auth/**'],
    });
  });

  it('gives no globs to a hook without diffContains and reports bad JSON', () => {
    const text =
      '{"id":"x","action":"block","condition":{"actorTypeNot":"USER"}}';
    expect(parseHook({ file: 'h.json', text })).toMatchObject({
      diffContains: [],
    });
    expect(parseHook({ file: 'h.json', text: '{' })).toMatchObject({
      error: expect.stringMatching(/./),
    });
  });
});

describe('a file that does not parse', () => {
  it('is named without a part of its text', () => {
    const hook = parseHook({ file: 'h.json', text: '{"pin": zzMADEUPzz}' });
    expect(hook).toEqual({ file: 'h.json', error: 'not JSON' });
    const flow = (text: string) => parseWorkflow({ file: 'w.yml', text });
    expect(flow('on: push\npin: "zzMADEUPzz\njobs: {}\n')).toEqual({
      file: 'w.yml',
      error: expect.stringMatching(/^not YAML: [A-Z_]+, line \d+$/),
    });
    expect(flow('on: push\npin: *zzMADEUPzz\n')).toEqual({
      file: 'w.yml',
      error: 'not parsed: ReferenceError',
    });
  });
});

describe('hookControls', () => {
  const tp = (file: string) => ({ id: `${file}#generateText:1`, file });
  const hook = (id: string, action: string, diffContains: string[]) => ({
    file: `.ai/hooks/${id}.json`,
    id,
    action,
    diffContains,
  });

  it('gives CL-HUMAN for require-human-approve and CL-GATE otherwise, by glob', () => {
    const found = hookControls({
      touchpoints: [
        tp('src/auth/login.ts'),
        tp('infra/deploy.ts'),
        tp('src/x.ts'),
      ],
      hooks: [
        hook('protected', 'require-human-approve', ['**/auth/**']),
        hook('infra', 'block', ['infra/**']),
        hook('none', 'block', ['docs/**']),
        hook('actor', 'block', []),
        { file: '.ai/hooks/bad.json', error: 'x' },
      ],
    });
    expect(found.map((c) => `${c.id} ${c.attachedTo}`)).toEqual([
      'CL-GATE:.ai/hooks/infra.json infra/deploy.ts#generateText:1',
      'CL-GATE:.ai/hooks/none.json ',
      'CL-HUMAN:.ai/hooks/protected.json src/auth/login.ts#generateText:1',
    ]);
  });
});

describe('ciGateControls', () => {
  const tp = (file: string) => ({
    id: `${file}#generateText:1`,
    file,
    class: 'text-generation' as const,
  });
  const touchpoints = [
    ...['src/a.ts', 'src/b.ts', 'packages/core/src/c.ts'].map(tp),
    { ...tp('.ai/skills/s.md'), class: 'prompt' as const },
    { ...tp('.claude/agents/a.md'), class: 'prompt' as const },
  ];
  const manifests: Manifest[] = [
    {
      dir: '',
      scripts: {
        'test:scripts': 'node --test x.mjs',
        'validate:skills': 'bash scripts/v.sh',
      },
    },
    { dir: 'packages/core', scripts: { 'test:unit': 'jest' } },
    {
      dir: '.claude',
      name: 'cfg',
      scripts: { 'validate:agents': 'node v.mjs .claude/agents' },
    },
    {
      dir: 'tools',
      name: 'other',
      scripts: { 'validate:agents': 'node v.mjs' },
    },
  ];
  const wf = (file: string, pullRequest: boolean, runs: string[]) => ({
    file,
    pullRequest,
    runs,
    steps: runs.map((run) => ({ run, dir: '', sure: true })),
    unread: [],
  });
  const gates = (workflows: ReturnType<typeof wf>[]) =>
    ciGateControls({
      touchpoints,
      workflows,
      manifests,
      tested: new Set([touchpoints[0].id, touchpoints[2].id]),
      shellTexts: new Map([['scripts/v.sh', 'ls .ai/skills']]),
    }).map((c) => `${c.id} | ${c.evidence} | ${c.attachedTo}`);

  it('attaches nothing to a step whose test runner names another test', () => {
    expect(
      gates([wf('ci.yml', true, ['pnpm run build', 'pnpm run test:scripts'])])
    ).toEqual(['CL-GATE:ci.yml | pull_request runs node --test | ']);
  });

  it("expands the touchpoint's own package scripts", () => {
    expect(gates([wf('ci.yml', true, ['pnpm -r run test:unit'])])).toEqual([
      'CL-GATE:ci.yml | pull_request runs jest | packages/core/src/c.ts#generateText:1',
    ]);
    // The root has no script of that name, so nothing runs.
    expect(gates([wf('ci.yml', true, ['pnpm run test:unit'])])).toEqual([
      'CL-GATE:ci.yml | pull_request runs no test runner | ',
    ]);
  });

  it('lists a push-only or runner-less workflow with nothing attached', () => {
    expect(
      gates([
        wf('push.yml', false, ['pnpm test']),
        wf('codeql.yml', true, ['codeql analyze']),
      ])
    ).toEqual([
      'CL-GATE:codeql.yml | pull_request runs no test runner | ',
      'CL-GATE:push.yml | not triggered by pull_request | ',
    ]);
  });

  it('gates a prompt when a pull_request step runs the validate script naming its folder', () => {
    expect(gates([wf('ci.yml', true, ['pnpm run validate:skills'])])).toEqual([
      'CL-GATE:ci.yml | pull_request runs "validate:skills" | .ai/skills/s.md#generateText:1',
    ]);
  });

  it('reads a --filter step from the package it selects, and a plain step from the root', () => {
    const run = (step: string) => gates([wf('ci.yml', true, [step])]);
    expect(run('pnpm --filter cfg run validate:agents')).toEqual([
      'CL-GATE:ci.yml | pull_request runs "validate:agents" | .claude/agents/a.md#generateText:1',
    ]);
    for (const step of [
      'pnpm --filter other run validate:agents',
      'pnpm run validate:agents',
      'pnpm -F nope validate:agents',
    ])
      expect(run(step)).toEqual([
        'CL-GATE:ci.yml | pull_request runs no test runner | ',
      ]);
  });
});

describe('checkProgramNotes', () => {
  const V = 'tools/v.ts';
  const notes = ({
    key = 'validate:all',
    script = 'node tools/v.ts',
    run = 'npm run validate:all',
    program = "read('.ai/skills');",
    shell = '',
  }) =>
    checkProgramNotes({
      touchpoints: [
        { id: 'a', file: '.ai/skills/a.md', class: 'prompt' },
        { id: 'c', file: 'src/a.ts', class: 'text-generation' },
      ],
      workflows: [parseWorkflow({ file: 'ci.yml', text: ci(run) })],
      manifests: [{ dir: '', scripts: { [key]: script } }],
      shellTexts: new Map([['v.sh', shell]]),
      sources: new Map([[V, parseSource({ path: V, text: program })]]),
    }).map((n) => `${n.touchpointId} ${n.rung} ${n.state} ${n.evidence}`);
  const ci = (run: string) =>
    `on: pull_request\njobs:\n  t:\n    steps:\n      - run: ${run}\n`;
  const TYPE = `a CL-TYPE unknown ${V}`;
  const BOTH = [TYPE, `a CL-GATE unknown ${V}`];

  it.each<[string, Parameters<typeof notes>[0], string[]]>([
    ['a script of a pull request', {}, BOTH],
    [
      'through a shell file, with a variable before the path',
      { script: 'bash v.sh', shell: 'node "$ROOT/tools/v.ts" --check' },
      BOTH,
    ],
    ['a script no pull request runs', { run: 'npm test' }, [TYPE]],
    ['one path to this prompt', { program: "read('.ai/skills/a.md');" }, BOTH],
    ['a path to another prompt', { program: "read('.ai/skills/b.md');" }, []],
    ['another folder', { program: "read('.ai/other');" }, []],
    [
      'a comment of a shell file',
      { script: 'bash v.sh', shell: '# see tools/v.ts' },
      [],
    ],
  ])('%s', (_label, input, expected) => {
    expect(notes(input)).toEqual(expected);
  });

  const GATE = (file: string) => [
    `a CL-TYPE unknown ${file}`,
    `a CL-GATE unknown ${file}`,
  ];
  it.each<[string, string, string[]]>([
    ['node tools/v.ts', '', BOTH],
    ['npx tsx tools/v.ts --check', '', BOTH],
    ['pnpm exec tsx@4 ./tools/v.ts', '', BOTH],
    ['bun tools/v.ts', '', BOTH],
    ['deno run -A tools/v.ts', '', BOTH],
    ['cd tools && node v.ts', '', BOTH],
    ['node ${{ github.workspace }}/tools/v.ts', '', BOTH],
    ['bash v.sh', 'npx tsx tools/v.ts', BOTH],
    [
      'bash v.sh',
      'for f in .ai/skills/*.md; do head -1 $f; done',
      GATE('v.sh'),
    ],
    ['node tools/w.ts .ai/skills', '', GATE('ci.yml')],
    ['npx prettier --check tools/v.ts', '', []],
    ['ls .ai/skills', '', []],
    ['node tools/w.ts', '', []],
  ])('a step that runs %s', (run, shell, expected) => {
    expect(notes({ script: 'jest', run, shell })).toEqual(expected);
    // The same behind a package script whose key names no check.
    const key = 'prompts:verify';
    const behind = expected.map((n) => n.replace('ci.yml', 'package.json'));
    expect(notes({ key, script: run, run: `npm run ${key}`, shell })).toEqual(
      behind
    );
    expect(notes({ key, script: run, run: 'npm test', shell })).toEqual([]);
  });
});
