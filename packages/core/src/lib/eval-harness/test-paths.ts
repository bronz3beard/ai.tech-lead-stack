/**
 * Which tests the `test` script of a package names. A script that names some
 * runs only those, so a new test in another place never runs. Pure.
 */
import path from 'node:path';

/** What runs the tests, each with its flags that stand alone. The word after any
 * other flag may be its value. The same flag can differ: `-w` is a number of
 * workers for jest, and no more than "watch" for the others. */
const ALONE = new Map([
  [
    'jest',
    /^(?:-[beiou]|--(?:bail|ci|colors?|coverage|detectOpenHandles|expand|forceExit|json|onlyChanged|passWithNoTests|runInBand|runTestsByPath|silent|updateSnapshot|verbose|watch(?:All)?))$/,
  ],
  [
    'vitest',
    /^(?:-w|--(?:coverage|globals|isolate|passWithNoTests|run|typecheck|watch))$/,
  ],
  [
    'mocha',
    /^(?:-[bcipw]|--(?:bail|check-leaks|colors?|exit|forbid-only|parallel|recursive|watch))$/,
  ],
  [
    'ava',
    /^(?:-[stuvw]|--(?:fail-fast|serial|tap|update-snapshots|verbose|watch))$/,
  ],
  [
    '--test',
    /^--(?:enable-source-maps|experimental-(?!config-file|loader).*|test-(?:force-exit|only|update-snapshots)|watch)$/,
  ],
]);
const ALONE_ANYWHERE = /^(?:--|--no-.*|-.*=.*)$/;
/** For these of jest, every word up to the next flag is a value. */
const TAKES_ALL =
  /^--(?:\w*(?:[pP]rojects|[rR]eporters|Patterns)|roots|setupFiles(?:AfterEnv)?|testMatch|testRegex)$/;
/** Flags that only say which tests to run. */
const PATH_FLAG = /--(?:testPathPatterns?|dir|spec)[= ]/g;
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
    const at = words.findIndex((w) => ALONE.has(path.posix.basename(w)));
    if (at < 0) continue;
    const runner = path.posix.basename(words[at]);
    const valuesOf = (flag: string) => {
      if (ALONE_ANYWHERE.test(flag) || ALONE.get(runner)?.test(flag)) return 0;
      return TAKES_ALL.test(flag) ? Infinity : 1;
    };
    let values = 0;
    const named = words.slice(at + 1).filter((word) => {
      if (word.startsWith('-')) {
        values = valuesOf(word);
        return false;
      }
      values -= 1;
      return (
        values < 0 && !(runner === 'vitest' && /^(?:run|watch)$/.test(word))
      );
    });
    // Without a path mocha looks in this folder only; the others look everywhere.
    if (named.length === 0 && runner === 'mocha') named.push('./test/');
    // These two look for the words anywhere in a path.
    const isAnywhere = runner === 'jest' || runner === 'vitest';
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
