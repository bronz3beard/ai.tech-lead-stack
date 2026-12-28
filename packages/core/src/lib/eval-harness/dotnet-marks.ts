/**
 * What marks a test in C# and F#. An attribute of the project's own, or of
 * another package, may ask for something first or be no test at all, so it is
 * no proof, unless its own code says what it is made from. Pure.
 */

const NAMES = 'Fact|Theory|Test|TestCase|TestMethod';
const LIBRARIES =
  'Xunit\\.|NUnit\\.Framework\\.|Microsoft\\.VisualStudio\\.TestTools\\.UnitTesting\\.';

/** A mark of xUnit, NUnit or MSTest. */
export const DOTNET_MARK = new RegExp(
  `\\[<?\\s{0,9}(?:${LIBRARIES})?(?:${NAMES})\\s{0,9}[\\](,>]`
);
/** One that may mark a test, by the end of its name. */
export const MAY_MARK = new RegExp(
  `\\[<?\\s{0,9}(?:\\w{1,60}\\.){0,9}\\w{0,60}(?:${NAMES})\\s{0,9}[\\](,>]`
);
/** A class of the project that hides the mark of a library. */
export const HIDES_MARK = new RegExp(`^(?:${NAMES})Attribute$`);

const MADE = new RegExp(
  `\\bclass\\s{1,9}(\\w{1,60}?)(?:Attribute)?\\s{0,9}(?:\\([^()]{0,300}\\)\\s{0,9})?:\\s{0,9}(?:${LIBRARIES})?(?:${NAMES})Attribute\\b`,
  'g'
);
/** Whether code uses a mark that it makes itself from one of a library:
 * `class LiveFactAttribute : FactAttribute`. That is a test, though it need not
 * run each time. */
export function usesMadeMark(code: string): boolean {
  const made = new Set([...code.matchAll(MADE)].map((m) => m[1]));
  return (
    made.size > 0 &&
    [
      ...code.matchAll(
        /\[\s{0,9}(?:\w{1,60}\.){0,9}(\w{1,60})\s{0,9}(?=[\](,])/g
      ),
    ].some((m) => made.has(m[1]))
  );
}
