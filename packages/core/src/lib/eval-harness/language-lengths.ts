/**
 * How long a written text is, sets of texts by their length, and what a
 * condition and a piece of code surely do with the texts of such a set. Pure.
 */
import type { Syntax } from './language-statements';

/** Sets in one answer; no person writes more. What is dropped is not known. */
const MAX_FOUND = 50;

/** From … to … signs, and from … to … words. */
export type Box = readonly [number, number, number, number];
export const ALL: Box = [0, Infinity, 0, Infinity];
/** A written text. A blank at its end, a letter of two bytes or an escape may
 * count or not, so its length has a least and a most. */
export type Size = `text ${number} ${number} ${number} ${number}`;
/** The texts with which a function ends. */
export type Range = `ends ${number} ${number} ${number} ${number}`;

const QUOTED =
  /^[&@r#]*("""|'''|["'`])([\s\S]*)\1#*(?:\.(?:to_string|to_owned|into|as_str|clone|toString|strip\w*|trim\w*)\(\)|\.(?:freeze|dup|strip))*$/;
/** `String::from("a")`, `new String("a")` */
const MADE = /^&?(?:new\s+)?String(?:::from)?\(([\s\S]*)\)$/;
const ESCAPE = /\\(?:u\{\w*\}|u\w{4}|U\w{8}|x\w{2}|[\s\S])/g;
/** `${name}`, `$name`, `#{name}`, `\(name)` */
const FILLED = /\$[\p{L}_{]|#\{|\\\(/u;
/** The length of a written text; null for all else. */
export function sizeOf(value: string, syntax: Syntax): Size | null {
  const [, quote, text] = QUOTED.exec(MADE.exec(value)?.[1] ?? value) ?? [];
  if (!quote || FILLED.test(text) || (quote === '`' && syntax !== 'go'))
    return null;
  const plain = text.replace(ESCAPE, (sign) =>
    /^\\[nrt]$/.test(sign) ? ' ' : 'x'
  );
  const words = plain.trim().split(/\s+/);
  // `"a" + "b"`
  if (plain.includes(quote) || words[0] === '') return null;
  const least = [...words.join(' ')].length;
  const most = Buffer.byteLength(text);
  return `text ${least} ${most} ${words.length} ${plain.split(/\s/).length}`;
}
export const boxOf = (size: Size | Range): Box => {
  const [a, b, c, d] = size.split(' ').slice(1).map(Number);
  return [a, b, c, d];
};
export const holdsAll = (outer: Box, own: Box) =>
  outer[0] <= own[0] &&
  own[1] <= outer[1] &&
  outer[2] <= own[2] &&
  own[3] <= outer[3];
/** Whether a text is one of those with which a function ends. */
export const isOneOf = (size: Size, range: Range): boolean =>
  holdsAll(boxOf(range), boxOf(size));

/** All that is in one of them, each once. */
export function join(lists: readonly (readonly Box[])[]): readonly Box[] {
  let out: Box[] = [];
  for (const box of lists.flat()) {
    if (out.some((x) => holdsAll(x, box))) continue;
    if (out.some((x) => holdsAll(box, x)))
      out = out.filter((x) => !holdsAll(box, x));
    if (out.length < MAX_FOUND) out.push(box);
  }
  return out;
}
export function both(a: readonly Box[], b: readonly Box[]): readonly Box[] {
  if (a[0] === ALL || b.length === 0) return b;
  if (b[0] === ALL || a.length === 0) return a;
  const all = a.flatMap((x) =>
    b.map((y): Box => [
      Math.max(x[0], y[0]),
      Math.min(x[1], y[1]),
      Math.max(x[2], y[2]),
      Math.min(x[3], y[3]),
    ])
  );
  return join([all.filter(([a, b, c, d]) => a <= b && c <= d)]);
}

/** With which texts a condition surely holds, and with which it does not. */
export interface Truth {
  yes: readonly Box[];
  no: readonly Box[];
}
export const ALWAYS: Truth = { yes: [ALL], no: [] };
export const NEVER: Truth = { yes: [], no: [ALL] };
export const UNKNOWN: Truth = { yes: [], no: [] };
export const not = ({ yes, no }: Truth): Truth => ({ yes: no, no: yes });
export const and = (parts: readonly Truth[]): Truth => ({
  yes: parts.reduce((all, p) => both(all, p.yes), ALWAYS.yes),
  no: join(parts.map((p) => p.no)),
});
export const or = (parts: readonly Truth[]): Truth => not(and(parts.map(not)));
/** It holds with these texts and with no others. */
export const surely = (yes: readonly Box[]): Truth => ({
  yes,
  no: yes.reduce(
    (all, [a, b, c, d]) =>
      both(
        all,
        [
          [0, a - 1, 0, Infinity],
          [b + 1, Infinity, 0, Infinity],
          [0, Infinity, 0, c - 1],
          [0, Infinity, d + 1, Infinity],
        ].filter(
          ([a, b, c, d]) => a <= b && c <= d && a < Infinity && c < Infinity
        ) as unknown as Box[]
      ),
    ALWAYS.yes
  ),
});

const WAYS = ['yes', 'no', 'fails'] as const;
/** For which texts a function gives back true, gives back false, or fails. */
export type Does = Readonly<Record<(typeof WAYS)[number], readonly Box[]>>;
const each = (texts: (way: keyof Does) => readonly Box[]): Does => ({
  yes: texts('yes'),
  no: texts('no'),
  fails: texts('fails'),
});
export const NOTHING = each(() => []);
export const FAILS: Does = { ...NOTHING, fails: [ALL] };
/** The one with the texts of a condition, and the other with the rest. */
export const pick = (t: Truth, a: Does, b: Does): Does =>
  each((way) => {
    const [own, other] = [a[way], b[way]];
    // It has all texts, so those of the other one count in any case.
    if (own[0] === ALL) return join([t.yes, other]);
    return join([both(t.yes, own), both(t.no, other), both(own, other)]);
  });

/** What a piece of code does with a text that comes to it. */
export interface Effect {
  /** It surely ends the function in this way, */
  ends: Does;
  /** or it ends it in no other way. */
  stays: Does;
}
export const GOES_ON: Effect = { ends: NOTHING, stays: each(() => [ALL]) };
/** `if (t) return how;` */
export const endsWhen = (t: Truth, how: Does): Effect => ({
  ends: each((way) => both(t.yes, how[way])),
  stays: each((way) => join([t.no, how[way]])),
});
/** `if (t) { a } else { b }` */
export const either = (t: Truth, a: Effect, b: Effect): Effect => ({
  ends: pick(t, a.ends, b.ends),
  stays: pick(t, a.stays, b.stays),
});
/** `a; b;` */
export const inOrder = (all: readonly Effect[]): Effect =>
  all.reduce(
    (a, b) => ({
      ends: each((way) => join([a.ends[way], both(a.stays[way], b.ends[way])])),
      stays: each((way) => both(a.stays[way], b.stays[way])),
    }),
    GOES_ON
  );

/** What a value has of the text: all of it, the number of its signs, a list of
 * its words, or their number. */
export type What = 'text' | 'signs' | 'list' | 'words';
const AS_LONG =
  /^(?:(?:l|r|mb)?(?:trim|strip)(?:start|end|left|right|leading|trailing|space|ming\w*|med)?|chars|runes?|characters|utf8|utf16|unicodescalars|codeunits|codepoints|graphemes|(?:as|get)?bytes|tochararray|clone|dup|freeze|orempty|if(?:empty|blank)|(?:as|to)?str(?:ing|val)?|tos|of|into|toowned|(?:to|str|mbstr|mbstrto|strto)?(?:low|upp)er(?:case\w*|cased|invariant)?|(?:down|up)case|capitaliz\w*)$/;
const COUNTS =
  /^(?:len|length|size|count|sizeof|bytesize|(?:mb|iconv|grapheme)?strlen|codepointcount|runecount(?:instring)?)$/;
const TO_NUMBER = /^(?:u?int\d*|to(?:int|i|long))$/;
/** What a method or a function makes of what it gets. */
const STEPS: readonly [What, RegExp, What][] = [
  ['text', AS_LONG, 'text'],
  ['text', COUNTS, 'signs'],
  ['text', /^strwordcount$/, 'words'],
  ['text', /split|^(?:fields|words|explode|components)$/, 'list'],
  ['list', COUNTS, 'words'],
  ['list', /^(?:to(?:list|array|a)|collect|aslist|of)$/, 'list'],
  ['signs', TO_NUMBER, 'signs'],
  ['words', TO_NUMBER, 'words'],
];
/** What they say of a text, from what is said of an empty one. */
const SAYS: readonly [RegExp, (isEmpty: Truth) => Truth][] = [
  [/^(?:is)?(?:nu?il?l?or)?(?:empty|blank|white\w*)$/, (isEmpty) => isEmpty],
  [/^(?:is)?non?t?(?:empty|blank|white\w*)$|^(?:present|any)$/, not],
  [/^is(?:set|binary|string|bitstring)$/, () => ALWAYS],
  [/^(?:is)?(?:null|nil|none)$|^is(?:list|map|atom|integer)$/, () => NEVER],
];
const SPLIT_BY =
  /(?:[sS]plit(?![aA]t)\w{0,20}|explode|components)\s?\(([^\n]{0,80})/g;
/** `split()`, `split(" ")`, `split("\\s+")`, but not `split(",")`. */
const AT_BLANKS =
  /^(?:\$?\w*\s?\)|[^"'/)\n]*(?:"(?: |\\\\s\+)"|'(?: |\\\\?s\+|\/\\s\+\/u?)'|\/\\s\+\/)|[^"'/\n]*\.(?:isW|w)hitespace)/;

const wordOf = (name: string) => name.toLowerCase().replace(/[_?!]/g, '');
/** What a method or a function makes of what it gets, when that is known. */
export const madeBy = (what: What | undefined, name: string) =>
  STEPS.find(([from, form]) => from === what && form.test(wordOf(name)))?.[2];
/** Whether a text is as a question says that has this name: `isBlank`. */
export const saysOf = (name: string) =>
  SAYS.find(([form]) => form.test(wordOf(name)))?.[1];
/** Whether all that splits a text in this code does so at its blanks. */
export const isAtBlanks = (code: string) =>
  [...code.matchAll(SPLIT_BY)].every(([, by]) => AT_BLANKS.test(by));
