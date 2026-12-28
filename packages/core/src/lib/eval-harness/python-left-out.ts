/**
 * Which Python tests a project leaves out from the outside: by a mark
 * (`-m "not slow"`, a hook in `conftest.py`) or by the name of their file
 * (`collect_ignore`). Pure.
 */
import type { Lexed } from './lex';
import { type Block, type Line, stringsIn } from './python-blocks';

/** The marks by which tests are left out: `ANY` for each mark, and null when
 * a test without one may be left out too. */
export type LeftOut = ReadonlySet<string> | null;
const ANY = '*';

const MARK = /\bmark\b(?:\s*\.\s*(\w+))?/g;
/** `pytest.mark.slow` in any of the lines. */
export const marksIn = (lines: readonly Line[]) =>
  lines.flatMap((l) => [...l.text.matchAll(MARK)].map((m) => m[1] ?? ANY));

export const isLeftOut = (by: LeftOut, marks: readonly string[]) =>
  by === null ||
  (by.size > 0 && marks.some((m) => m === ANY || by.has(ANY) || by.has(m)));

export const allLeftOut = (each: readonly LeftOut[]): LeftOut =>
  each.includes(null) ? null : new Set(each.flatMap((by) => [...(by ?? [])]));

/** `-m "not slow and not llm"` in the `addopts` of a settings file. */
export function leftOutBySettings(settings: readonly string[]): LeftOut {
  const marks = new Set<string>();
  for (const text of settings)
    for (const { index } of text.matchAll(/\baddopts\b/g)) {
      const rest = text.slice(index, index + 2_000);
      const own = rest.slice(0, /\n\s*(?:\[|[\w.-]+\s*=)/.exec(rest)?.index);
      const by = /[\s"']-m[\s"',=]*([\w ()]+)/.exec(own)?.[1].trim();
      if (by === undefined) continue;
      if (!/^not \w+(?: and not \w+)*$/.test(by)) return null;
      for (const [, mark] of by.matchAll(/not (\w+)/g)) marks.add(mark);
    }
  return marks;
}

/** A hook reads the marks of a test. */
const BY_MARK = /\b(?:keywords|get_closest_marker|iter_markers|own_markers)\b/;
/** A hook takes tests out of the list. */
const DROPS =
  /\bdeselected\b|\bitems\s*\[\s*:\s*\]\s*=|\bitems\s*\.\s*(?:remove|pop|clear)\b/;
/** `skip_slow = pytest.mark.skip(…)` leaves nothing out alone. */
const NAMES_MARK = /^\s*\w+\s*=\s*(?:\w+\s*\.\s*)?mark\b/;

/** `"slow" in item.keywords`, `item.get_closest_marker("slow")` */
const SAYS_MARK = /["']\s+in\b|markers?\s*\(\s*(?:name\s*=\s*)?["']/;
/** `if "slow" in item.keywords and not run_slow:` */
function asksForMark(text: string): boolean {
  if (!/^\s*(?:el)?if\b/.test(text) || /\bor\b/.test(text)) return false;
  return text
    .split(/\band\b/)
    .some(
      (part) =>
        BY_MARK.test(part) &&
        !/\bnot\b|\bis\b|==/.test(part.replace(/\bis\s+not\s+None\b/g, ''))
    );
}
/** Whether a line that runs for each test may leave out any of them. */
export const mayLeaveOut = ({ text }: Line, maySkip: RegExp) =>
  (DROPS.test(text) || maySkip.test(text)) && !NAMES_MARK.test(text);

/** What a hook or a fixture for all tests does with them: the marks `by` which
 * it leaves some out, and those that it `gives`. Only what stands under a
 * question for a mark surely lets the others run. */
export function readHook({
  block,
  lexed,
  constants,
  maySkip,
}: {
  block: Block;
  lexed: Pick<Lexed, 'strings'>;
  /** The strings behind the names in it: `if SLOW in item.keywords`. */
  constants: () => readonly string[];
  maySkip: RegExp;
}): { by: LeftOut; gives: string[] } {
  const by = new Set<string>();
  const gives: string[] = [];
  let under = Infinity;
  for (const line of block.lines) {
    const indent = line.text.search(/\S/);
    if (indent > under) continue;
    under = Infinity;
    const words = stringsIn(lexed, line).map((s) => s.text);
    if (asksForMark(line.text)) {
      under = indent;
      const marks = SAYS_MARK.test(line.text) ? words : constants();
      for (const mark of marks.length > 0 ? marks : [ANY]) by.add(mark);
      continue;
    }
    const given = /\badd_marker\b/.test(line.text)
      ? [...marksIn([line]), ...words]
      : null;
    // `add_marker(skip_slow)`
    if (given?.length === 0 || mayLeaveOut(line, maySkip))
      return { by: null, gives };
    gives.push(...(given ?? []));
  }
  return { by, gives };
}

/** Whether a line of a `conftest.py` such as `collect_ignore = ["test_a.py"]`
 * may name `file`. */
export function isIgnoredBy({
  line,
  lexed,
  file,
}: {
  line: Line;
  lexed: Pick<Lexed, 'strings'>;
  file: string;
}): boolean {
  if (!/\bcollect_ignore/.test(line.text)) return false;
  const paths = stringsIn(lexed, line).map((s) => s.text);
  return paths.length === 0
    ? !/=\s*\[\s*\]\s*$/.test(line.text)
    : paths.some(
        (p) =>
          /[^\w./-]/.test(p) ||
          `/${file}/`.includes(`/${p.replace(/^[./]+|\/+$/g, '')}/`)
      );
}
