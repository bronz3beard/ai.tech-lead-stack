/**
 * The autoeval script must load. It imports the plan-contract validator from
 * packages/core; a wrong path makes every run fail before any check starts.
 * Importing runs nothing: the script calls `run` only when it is run directly.
 *
 * The file extension is needed: without it Jest resolves the `.mjs` wrapper of
 * the same name, which it cannot load.
 */
jest.mock('child_process', () => ({ execSync: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { run } = require('../autoeval-check.ts');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { execSync } = require('child_process') as { execSync: jest.Mock };

/**
 * A fake shell. git: the branch is behind main, and main added
 * docs/only-on-main.md since the branch left it. A two-dot diff lists that
 * file; a three-dot diff that drops deletions lists only the branch's own
 * changes, here none.
 */
function fakeShell({
  testsFail,
  diff = '',
}: {
  testsFail: boolean;
  diff?: string;
}) {
  execSync.mockImplementation((command: string) => {
    if (command === 'npm test') {
      if (testsFail) throw new Error('Command failed: npm test');
      return Buffer.from('');
    }
    if (!command.includes('--name-only')) return Buffer.from(diff);
    const branchOnly =
      command.includes('main...HEAD') && command.includes('--diff-filter=d');
    return Buffer.from(branchOnly ? '' : 'docs/only-on-main.md\n');
  });
}

function runAndReport() {
  const exit = jest
    .spyOn(process, 'exit')
    .mockImplementation((() => undefined) as never);
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  run();
  const report = JSON.parse(String(log.mock.calls.at(-1)?.[0]));
  return { report, exitCode: exit.mock.calls[0]?.[0] };
}

describe('autoeval-check', () => {
  afterEach(() => jest.restoreAllMocks());

  test('loads and exports run', () => {
    expect(typeof run).toBe('function');
  });

  test('checks only the files the branch changed, also when it is behind main', () => {
    fakeShell({ testsFail: false });
    const { report, exitCode } = runAndReport();
    expect(report).toEqual(
      expect.objectContaining({ passed: true, testsPassed: true })
    );
    expect(exitCode).toBe(0);
  });

  test('a failing npm test fails the check and says so', () => {
    fakeShell({ testsFail: true });
    const { report, exitCode } = runAndReport();
    expect(report.passed).toBe(false);
    expect(report.testsPassed).toBe(false);
    expect(report.violations).toContain('npm test failed');
    expect(exitCode).toBe(1);
  });

  test('counts console.log only on lines the branch adds', () => {
    const context = ' console.log(report);\n-console.log(old);\n';
    fakeShell({ testsFail: false, diff: context });
    expect(runAndReport().report.violations).toEqual([]);

    fakeShell({ testsFail: false, diff: `${context}+console.log(debug);\n` });
    expect(runAndReport().report.violations).toEqual(['Contains console.log']);
  });
});
