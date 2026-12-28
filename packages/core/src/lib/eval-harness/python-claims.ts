/**
 * What a Python test says about the model: whether it was asked. Pure.
 */
import { SELF } from './python-follow';
import { addTo, oncePer, type Part, type pythonParts } from './python-parts';
import { namesIn, withoutTypes } from './python-uses';

/** What a stand-in is asked: `create.assert_called_once()`. */
const ASKED =
  /^(?:assert_(?:(?:not_|any_)?(?:called|await)\w*|any_call|has_calls|has_awaits)|called|awaited|(?:call|await)_(?:count|args)\w*|mock_calls)$/;
const NOT_ASKED =
  /^\s*assert\s+not\b|\bassertFalse\s*\(|(?:==|,|\bis)\s*(?:0|False|\[\s*\])(?![\w.])/;
/** More words in one line no person wrote. */
const MAX_WORDS = 200;

const wordsOf = (name: string) => name.toLowerCase().split('_').filter(Boolean);

export function pythonClaims(names: ReturnType<typeof pythonParts>) {
  /** The places in some lines that look at what a stand-in was asked. */
  const looksIn = oncePer((part: Part) =>
    part.lines.flatMap((line) => {
      if (!/call|await/.test(line.text)) return [];
      return namesIn(line.text).flatMap(({ use }) => {
        const at = use.chain.findIndex((name) => ASKED.test(name));
        const all = [use.root, ...use.chain.slice(0, at)];
        const of = all.filter((name) => name && !SELF.test(name));
        if (at < 0 || of.length === 0) return [];
        const isNot = /_not_/.test(use.chain[at]) || NOT_ASKED.test(line.text);
        return [{ of, isNot }];
      });
    })
  );
  /** The words next to each word of a function: `client` of `asked` in
   * `with patch("app.ask.client") as asked:`. A parameter may be from what stands
   * above the function. */
  const saidIn = oncePer((part: Part) => {
    const by = new Map<string, string[][]>();
    const above: string[] = [];
    for (const line of part.lines) {
      const texts = names.textsIn(part, line).map((t) => t.text);
      const words = [line.text, ...texts].join(' ').match(/\w+/g) ?? [];
      if (words.length > MAX_WORDS) continue;
      if (/^\s*@/.test(line.text)) above.push(...words);
      const { parameters } = withoutTypes(line.text);
      for (const name of new Set(words)) addTo(by, name, words);
      for (const name of parameters) addTo(by, name, above);
    }
    return by;
  });
  /** Whether a test saw that the model was asked, or that it was not; null when
   * it does not look. `chain` is how the product asks it: `client`, `create`. */
  const sawAsked = (
    own: readonly Part[],
    chain: readonly string[]
  ): boolean | null => {
    const last = chain.at(-1)!;
    const known = new Set(chain.flatMap(wordsOf));
    const seen = new Set<boolean>();
    for (const part of own)
      for (const { of, isNot } of looksIn(part)) {
        const isOfModel =
          of.length > 1
            ? of.at(-1) === last
            : [[of[0]], ...(saidIn(part).get(of[0]) ?? [])].some((words) =>
                words.flatMap(wordsOf).some((w) => known.has(w))
              );
        if (isOfModel) seen.add(!isNot);
      }
    return seen.has(true) || (seen.size > 0 ? false : null);
  };

  return { sawAsked };
}
