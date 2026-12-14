import {
  hookControls,
  parseHook,
  parseWorkflow,
  runnerIn,
} from '../detect-gates';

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
    });
  });

  it('reports a file that is not a workflow', () => {
    expect(parseWorkflow({ file: 'w.yml', text: 'a: [' })).toMatchObject({
      file: 'w.yml',
      error: expect.stringMatching(/./),
    });
  });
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

describe('runnerIn', () => {
  it.each([
    ['npx jest --ci', 'jest'],
    ['node --test scripts/x.test.mjs', 'node --test'],
    ['pnpm -r test', 'pnpm -r test'],
    ["sh -c 'npm test'", 'npm test'],
    ['pnpm run test:scripts', undefined],
    ['npm run jest-config', undefined],
  ])('%s ⇒ %s', (text, expected) => {
    expect(runnerIn(text)).toBe(expected);
  });
});
