import { parseWorkflow } from '../detect-gates';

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
