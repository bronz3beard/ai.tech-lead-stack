/**
 * Which tests the `test` script of a package names. A script that names some
 * runs only those, so a new test in another place never runs. Pure.
 */
import path from 'node:path';

/** What runs the tests; the words after it may name them. */
const RUNNER = /^(?:jest|vitest|mocha|ava|--test)$/;
/** Flags that only say which tests to run. */
const PATH_FLAG = /--(?:testPathPatterns?|dir)[= ]/g;
/** Flags that stand alone. The word after any other one may be its value. */
const ALONE =
  /^(?:-[iuw]|--(?:ci|coverage|watch(?:All)?|runInBand|verbose|silent|bail|forceExit|detectOpenHandles|passWithNoTests|runTestsByPath|run|recursive|exit|(?:no|experimental)-.*)|-.*=.*)$/;
const isValue = (before: string) =>
  before.startsWith('-') && !ALONE.test(before);
/** A word may be in quotes, or have a part that is. */
const WORDS = /(?:"[^"]*"|'[^']*'|[^\s"'])+/g;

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
  // After these the folder of a path is not known.
  if (/\bcd\s|\$|\s\.\.\//.test(script)) return [];
  let out: string[] = [];
  for (const command of script.split(/&&|\|\||[;|\n]|\d?>/)) {
    const words = (command.replace(PATH_FLAG, '').match(WORDS) ?? []).map(
      (word) => word.replace(/["']/g, '')
    );
    const at = words.findIndex((w) => RUNNER.test(path.posix.basename(w)));
    if (at < 0) continue;
    const named = words
      .slice(at + 1)
      .filter(
        (word, i, all) =>
          !word.startsWith('-') &&
          word !== 'run' &&
          !(i > 0 && isValue(all[i - 1]))
      );
    // These two look for the words anywhere in a path.
    const isAnywhere = /(?:jest|vitest)$/.test(words[at]);
    const runs = (word: string) => {
      const place = path.posix.join(word).replace(/^\.\/?$/, '');
      if (/[*{]/.test(place)) return path.matchesGlob(file, place);
      return isAnywhere ? file.includes(place) : file.startsWith(place);
    };
    if (named.length === 0 || named.some(runs)) return [];
    out = out.concat(named);
  }
  return out;
}
