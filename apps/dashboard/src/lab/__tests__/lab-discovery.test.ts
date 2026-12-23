/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const APP_ROOT = path.join(__dirname, '../../..');

/** The test files one Jest project would run, as paths inside the app. */
function testsOf(project: 'site' | 'lab'): string[] {
  const out = execFileSync(
    process.execPath,
    [
      require.resolve('jest/bin/jest'),
      '--listTests',
      '--json',
      '--selectProjects',
      project,
    ],
    { cwd: APP_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  );
  // Jest prints "Running one project: …" before the list.
  const files: string[] = JSON.parse(out.slice(out.indexOf('[')));
  return files.map((file) => path.relative(APP_ROOT, file));
}

// An unescaped "(lab)" in testMatch matches the folder "lab" instead, and the
// tests under src/app/(lab)/ would then run in neither project, silently.
describe('Jest finds the lab’s tests', () => {
  it('runs src/app/(lab) tests in the lab project only', () => {
    const inLabRoutes = (file: string) => file.startsWith('src/app/(lab)/');
    expect(testsOf('lab').filter(inLabRoutes)).not.toEqual([]);
    expect(
      testsOf('site').filter(
        (file) => inLabRoutes(file) || file.startsWith('src/lab/')
      )
    ).toEqual([]);
  }, 60_000);
});
