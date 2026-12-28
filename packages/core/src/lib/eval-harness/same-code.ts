/**
 * Whether the recipes of two places have the same code but for the names of
 * those places, such as their path, their class or their package. The report
 * prints it once then. In doubt it is not the same: a recipe too many only takes
 * room, one too few gives a place the code of another project. Pure.
 */
import { evalName, pascal } from './kits/kit';
import type { Solution } from './solutions';

/** A path or a name with its dots, a line break, or any other sign. */
const TOKEN = /[\p{L}\p{M}\p{N}_$@./\\:-]+|\n|\S/gu;
/** `HTTPClientEe47_test` → http, client, ee, 47, test. */
const WORD =
  /\p{Lu}+(?!\p{Ll})|\p{Lu}?[\p{Ll}\p{Lt}\p{Lm}\p{Lo}\p{M}]+|\p{N}+/gu;
const wordsOf = (text: string) =>
  (text.match(WORD) ?? []).map((word) => word.toLowerCase());
/** A name that a text declares, in any of the languages with a kit. */
const DECLARED =
  /(?<![\p{L}\p{N}_])(?:package|namespace|module|mod|class|object|interface|struct|record|enum|trait|type|impl|function|fn)\s+([\p{L}\p{M}\p{N}_.\\]+)/gu;

export interface OwnCode {
  tokens: readonly string[];
  /** Whether a word is one of the place: in its path or in a name declared there. */
  isOwn: (word: string) => boolean;
}

/** The words of the names that a text declares, for `ownCode`: many places can
 * share one file. Not every word: `test` or `it` can tell two projects apart. */
export const wordsIn = (text: string): ReadonlySet<string> =>
  new Set([...text.matchAll(DECLARED)].flatMap(([, name]) => wordsOf(name)));

export function ownCode({
  place: { file, line },
  recipe: { title, files, doneWhen },
  words,
}: {
  place: { file: string; line: number };
  recipe: Solution;
  /** Of the file of the place, when its text is at hand. */
  words?: ReadonlySet<string>;
}): OwnCode {
  const called = evalName(file);
  // In the name of a class the digits of `client2-3fab` stand together.
  const names = new Set(wordsOf(`${called} ${pascal(called)} ${file} ${line}`));
  const code = files.flatMap((f) => [f.path, f.code]);
  return {
    tokens: [title, doneWhen, ...code].join('\n').match(TOKEN) ?? [],
    isOwn: (word) => names.has(word) || words?.has(word) === true,
  };
}

/** Whether `token` says the same as `other` but for words of its own place. */
function isName({
  token,
  other,
  isOwn,
}: { token: string; other: string } & Pick<OwnCode, 'isOwn'>) {
  const others = new Set(wordsOf(other));
  const words = wordsOf(token);
  return words.length > 0 && words.every((w) => others.has(w) || isOwn(w));
}

export const isSameCode = (a: OwnCode, b: OwnCode) =>
  a.tokens.length === b.tokens.length &&
  a.tokens.every((token, i) => {
    const other = b.tokens[i];
    return (
      token === other ||
      (isName({ token, other, isOwn: a.isOwn }) &&
        isName({ token: other, other: token, isOwn: b.isOwn }))
    );
  });
