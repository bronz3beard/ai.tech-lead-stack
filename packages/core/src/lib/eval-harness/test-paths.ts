/**
 * Which tests the `test` script of a package names. A script that names some
 * runs only those, so a new test in another place never runs. Pure.
 */
import path from 'node:path';
import { namesTest, runsOf } from './test-runs';

/** The paths and patterns that `script` names when they leave out the test
 * `file`; none when it runs that test, or when that is not known. All paths are
 * from the folder of the package. */
export function pathsWithout({
  script,
  file,
}: {
  script: string;
  file: string;
}): string[] {
  const step = { run: script, dir: '', sure: true };
  const { runners, isUnclear } = runsOf(step, {
    manifests: [],
    shellTexts: new Map(),
  });
  // One without a path runs every test that it finds.
  const isLeftOut = runners.every(
    (runner) =>
      runner.tests.paths.length > 0 && namesTest({ runner, file }) === false
  );
  if (isUnclear || !isLeftOut) return [];
  // After `cd app` a path is from that folder.
  return runners.flatMap(({ tests, at }) =>
    tests.paths.map((p) => (at && at !== '.' ? path.posix.join(at, p) : p))
  );
}
