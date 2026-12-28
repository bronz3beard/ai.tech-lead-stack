/**
 * Whether a Python expression surely holds nothing, as in `text.strip()` of an
 * empty text. What cannot be told is null. The texts in the code hold only
 * blanks when they are blank (`filled`). Pure.
 */
import { nextSign } from './python-uses';

/** `None`; `""`, `[]`, `0` or `False`; `"  "`; and something with a member that
 * is one of them, as a request with an empty text. */
export type Kind =
  'none' | 'empty' | 'blank' | 'in-none' | 'in-empty' | 'in-blank';
/** All that a value may be; null when it may hold something. */
export type Nothing = readonly Kind[] | null;

const EMPTY =
  /^(?:False|0(?:\.0*)?|\[\s*\]|\{\s*\}|\(\s*\)|(?:list|dict|set|tuple|str)\(\s*\))$/;
const TEXT = /^[a-zA-Z]{0,2}("""|'''|["'])([\s\S]*)\1$/;
/** What a string holds as it is written: `\n`. */
const BLANK = /^(?:\s|\\[nrt])*$/;
/** A text without its blanks, a request as a whole, and what is as empty as
 * what it is asked of. */
const CUTS = /^(?:l?strip|rstrip|split|splitlines)$/;
const WHOLE = /^(?:json|get_json|form|args|values|data|body|model_dump|dict)$/;
const SAME =
  /^(?:get|pop|copy|items|keys|lower|upper|title|casefold|replace|encode|decode)$/;
/** A longer one no person wrote. */
const MAX_TEXT = 2000;
const MAX_DEPTH = 20;

/** The pieces of a list or of the arguments of a call. */
export function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  for (let from = 0; from < text.length;) {
    const to = nextSign(text, from, ',');
    pieces.push(text.slice(from, to));
    from = to + 1;
  }
  return pieces.filter((piece) => /\S/.test(piece));
}
/** What stands in the brackets that open at a place. */
export const insideOf = (text: string, open: number) =>
  text.slice(open + 1, nextSign(text, open + 1, ')]}'));

/** The code without what stands in its brackets, each sign at its place. */
function outside(text: string): string {
  let out = '';
  let depth = 0;
  for (const c of text) {
    if (')]}'.includes(c)) depth--;
    out += depth > 0 ? ' ' : c;
    if ('([{'.includes(c)) depth++;
  }
  return out;
}
/** Both sides of the first of some words that stands outside of brackets. */
export function cutAt(
  text: string,
  word: RegExp
): [string, string, string] | null {
  const m = word.exec(outside(text));
  return m
    ? [text.slice(0, m.index), text.slice(m.index + m[0].length), m[1]]
    : null;
}

export function readNothing(valueOfName: (name: string) => Nothing) {
  const valueOf = (code: string, depth = 0): Nothing => {
    const text = code.replace(/^\s*(?:await\s+|\w+\s*:=)?\s*/, '').trimEnd();
    if (text.length > MAX_TEXT || depth > MAX_DEPTH) return null;
    const go = (part: string) => valueOf(part, depth + 1);
    if (text === 'None') return ['none'];
    if (EMPTY.test(text)) return ['empty'];
    const said = TEXT.exec(text)?.[2];
    if (said !== undefined)
      return said === '' ? ['empty'] : BLANK.test(said) ? ['blank'] : null;
    const root = /^\w*/.exec(text)![0];
    let at = root.length;
    let value: Nothing;
    if (root) value = valueOfName(root);
    else {
      const inside = insideOf(text, at);
      at += inside.length + 2;
      value = /^\([^,]*$/.test(outside(text.slice(0, at))) ? go(inside) : null;
    }
    // `.get("text", "").strip()`, `["text"]`
    while (value && at < text.length) {
      const [step, name] = /^\s*\.\s*(\w+)|^\s*\[/.exec(text.slice(at)) ?? [];
      if (!step) return null;
      if (name) at += step.length;
      const isCall = !name || /^\s*\(/.test(text.slice(at, at + 9));
      if (isCall) at = nextSign(text, at, name ? '(' : '[');
      if (isCall) at += insideOf(text, at).length + 2;
      if (name && isCall && !CUTS.test(name) && !SAME.test(name))
        if (!WHOLE.test(name)) return null;
      if (name && WHOLE.test(name)) continue;
      value = value.map((kind) => {
        const own = kind.replace('in-', '') as Kind;
        return own === 'blank' && name && CUTS.test(name) ? 'empty' : own;
      });
    }
    return value;
  };

  return { valueOf };
}
