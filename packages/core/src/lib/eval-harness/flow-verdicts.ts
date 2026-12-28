/**
 * The checks in the code around an AI call, for the languages that are not
 * parsed: a limit on its input, a check of its answer, a second try. Asks
 * `language-flow.ts` about each call, with every file that may use the function
 * around it. Pure.
 */
import type { Touchpoint } from './inventory-schema';
import { isSurelyNamedEval } from './language-checks';
import { type Callers, flowOf, type SourceFile } from './language-flow';
import { languageOf } from './language-links';
import { ownPart, type Verdict } from './language-verdicts';
import { lex, type Lexed } from './lex';
import { isParsed } from './required-controls';

interface Text {
  file: string;
  text: string;
}
type Source = SourceFile & { lexed: Lexed };
/** A file that is lexed when something asks for it: few of them name a function
 * around a call. */
function sourceOf(t: Text): Source {
  let lexed: Lexed | undefined;
  return {
    ...t,
    get lexed() {
      return (lexed ??= lex(t));
    },
  };
}

/** The line of a string that names the function, or 0: `"asks#create"`,
 * `[AskController::class, 'ask']`, `getattr(tools, "ask")`. What it does with
 * the call cannot be followed. The key of a value names no function. */
function namedInText(
  { lexed: { code, strings, lineAt } }: Source,
  name: string
) {
  const said = new RegExp(`^(?:[^\\s/]*[^\\w\\s/-])?${name}[!?]?$`);
  const string = strings.find(
    (s) =>
      said.test(s.text) &&
      !/^.?\s*(?::(?!:)|=>)/.test(code.slice(s.end, s.end + 9)) &&
      !/[\w)\]]\[.?$/.test(code.slice(Math.max(0, s.at - 3), s.at))
  );
  return string ? lineAt(string.at) : 0;
}

/** Who calls a function of this name in `sources`. A file counts as soon as it
 * holds the name: the call may go through an interface, and a caller too many
 * only turns a gap into "could not tell". */
function callersIn(own: Source, sources: readonly Source[], unread?: string) {
  return (name: string): Callers => {
    const word = new RegExp(`(?<!\\w)${name}(?!\\w)`);
    const files = sources.filter(
      (s) => s !== own && s.text.includes(name) && word.test(s.text)
    );
    if (unread) return { files, unclear: unread };
    for (const s of [own, ...files]) {
      const line = namedInText(s, name);
      if (line) return { files, unclear: `${s.file}:${line}` };
    }
    return { files };
  };
}

/** What the code around each call says. A vector has no fields to check and is
 * the same when it is asked for again, so nothing definite is said about it. */
export function flowVerdicts({
  touchpoints,
  texts,
  unread = [],
}: {
  touchpoints: readonly Pick<
    Touchpoint,
    'id' | 'file' | 'line' | 'class' | 'callee'
  >[];
  /** The code that is not parsed, without its tests: what a test checks is not
   * checked when the program runs. */
  texts: readonly Text[];
  /** Files of that kind that could not be read. */
  unread?: readonly string[];
}): Verdict[] {
  const calls = touchpoints.filter(
    (t) => t.class !== 'prompt' && !isParsed(t.file)
  );
  const called = new Set(calls.map((t) => languageOf(t.file)));
  const sources = texts
    .filter((t) => called.has(languageOf(t.file)))
    .map((t) => sourceOf(ownPart(t)));
  const byFile = new Map(sources.map((s) => [s.file, s]));
  return calls.flatMap(({ id, file, line, callee, class: cls }) => {
    const source = byFile.get(file);
    const language = languageOf(file);
    if (!source || !language) return [];
    const isSame = (f: string) =>
      languageOf(f) === language &&
      // An eval checks for itself, not for the program.
      (isSurelyNamedEval(file) || !isSurelyNamedEval(f));
    const callersOf = callersIn(
      source,
      sources.filter((s) => isSame(s.file)),
      unread.find(isSame)
    );
    const found = Object.entries(flowOf({ source, line, callee, callersOf }));
    return found.flatMap(([rung, { state, evidence }]): Verdict[] => {
      const isOfText = rung === 'CL-TYPE' || rung === 'LR7-retry';
      if (cls === 'embedding' && isOfText && state !== 'unknown') return [];
      // A gap names its place already.
      const isPlace = evidence === `${file}:${line}` && state === 'absent';
      const named = isPlace ? [] : [evidence];
      return [{ touchpointId: id, rung, state, evidence: named }];
    });
  });
}
