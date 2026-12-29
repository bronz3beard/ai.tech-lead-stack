/**
 * Whether a Python expression surely holds nothing, as in `text.strip()` of an
 * empty text, or a text of a known size, and what a condition on it gives. What
 * cannot be told is null. The texts in the code hold only blanks when they are
 * blank, and an `x` for each other sign (`filled`). Pure.
 */
import { nextSign } from './python-uses';

/** A text of so many signs and words, its words in a list, and a number. */
type Size = `text ${number} ${number}` | `words ${number}` | `size ${number}`;
/** `None`; `""`, `[]`, `0` or `False`; `"  "`; and something with a member that
 * is one of them, as a request with an empty text. */
export type Kind =
  'none' | 'empty' | 'blank' | 'in-none' | 'in-empty' | 'in-blank' | Size;
/** All that a value may be; null when it may hold something else. */
export type Nothing = readonly Kind[] | null;
const SIZE = /^(?:text|words|size) (\d+)(?: (\d+))?$/;
/** Whether a value surely holds nothing. */
export const isNothing = (value: Nothing): boolean =>
  !!value && !value.some((kind) => SIZE.test(kind));

const EMPTY =
  /^(?:False|0(?:\.0*)?|\[\s*\]|\{\s*\}|\(\s*\)|(?:list|dict|set|tuple|str)\(\s*\))$/;
const TEXT = /^[a-zA-Z]{0,2}("""|'''|["'])([\s\S]*)\1$/;
/** One text as it is, without blanks around it. */
const ONE_TEXT = /^[rRuU]?("""|'''|["'])([^\s"'](?:[^"']*[^\s"'])?)\1$/;
/** What a string holds as it is written: `\n`. */
const BLANK = /^(?:\s|\\[nrt])*$/;
/** They hold nothing when what they get does: `len(text)`. */
const KEEPS =
  /^(?:len|list|set|tuple|sorted|dict|bool|sum|any|reversed|enumerate)$/;
/** A text without its blanks, a request as a whole, and what is as empty as
 * what it is asked of. */
const CUTS = /^(?:l?strip|rstrip|split|splitlines)$/;
const WHOLE =
  /^(?:json|get_json|form|args|values|data|body|POST|GET|model_dump|dict)$/;
/** `json.loads(request.body)` holds what the request does. */
const LOADS =
  /\bjson\s{0,9}\.\s{0,9}loads\(\s{0,9}([\w.]{1,200})(?:\.decode\([^()]{0,99}\))?\s{0,9}\)/g;
/** A text is as long after them. */
const AS_LONG = /^(?:l?strip|rstrip|lower|upper|title|casefold|capitalize)$/;
const SAME =
  /^(?:get|pop|copy|items|keys|lower|upper|title|casefold|replace|encode|decode)$/;
const COMPARES =
  /\s*(==|!=|<=|>=|<|>|(?<![.\w])(?:is\s+not|not\s+in|is|in)(?![.\w]))\s*/;
const NUMBER = /^\d{1,9}(?:\.\d{1,9})?$/;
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
export function outside(text: string): string {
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
const isThere = (kind: Kind) => !/^(?:none|empty)$/.test(kind);
const join = (a: Nothing, b: Nothing): Nothing =>
  a && b ? [...new Set([...a, ...b])] : null;
const joinAll = (all: readonly Nothing[]) => all.reduce(join, []);
/** How long it is. */
const lengthOf = (kind: Kind): number | null =>
  kind === 'empty' ? 0 : Number(SIZE.exec(kind)?.[1] ?? NaN) || null;
/** What a text of a known size gives when it is asked for `step`. */
function askText(kind: Kind, step: string, name = ''): Nothing {
  const words = /^text\b/.test(kind) && SIZE.exec(kind)?.[2];
  if (!words || !/\(\s*\)$/.test(step)) return null;
  if (AS_LONG.test(name)) return [kind];
  return name === 'split' ? [`words ${Number(words)}`] : null;
}
/** The answer that is right for each, or null. */
function agree<T>(all: readonly T[], ask: (one: T) => boolean | null) {
  const [first = null, ...others] = all.map(ask);
  return others.every((o) => o === first) ? first : null;
}
const not = (is: boolean | null) => (is === null ? null : !is);

export function readNothing(
  valueOfName: (name: string) => Nothing,
  /** What `question.text` holds, or `db.load(…)` gives (`db.load()`); undefined
   * when that is not known by itself. */
  valueOfMember: (name: string) => Nothing | undefined = () => undefined,
  /** The number that a name of the product stands for. */
  numberOfName: (name: string) => number | null = () => null
) {
  const valueOf = (code: string, depth = 0): Nothing => {
    const text = code
      .replace(/^\s*(?:await\s+|\w+\s*:=)?\s*/, '')
      .replace(LOADS, '$1')
      .trimEnd();
    if (text.length > MAX_TEXT || depth > MAX_DEPTH) return null;
    const go = (part: string) => valueOf(part, depth + 1);
    const hasWords = /\s(?:if|or|and)\s/.test(text);
    const asked = hasWords && cutAt(text, /\sif\s/);
    const other = asked && cutAt(asked[1], /\selse\s/);
    if (other) {
      const is = truthOf(other[0], depth + 1);
      if (is !== null) return go(is ? asked[0] : other[1]);
      return join(go(asked[0]), go(other[1]));
    }
    for (const word of hasWords ? ['or', 'and'] : []) {
      const sides = cutAt(text, new RegExp(`\\s${word}\\s`));
      if (!sides) continue;
      const isOr = word === 'or';
      const [first, second] = sides.slice(0, 2).map(go);
      if (!first) return truthOf(sides[0], depth + 1) === !isOr ? second : null;
      const kept = first.filter((kind) => isThere(kind) === isOr);
      return kept.length === first.length ? kept : join(kept, second);
    }
    if (text === 'None') return ['none'];
    if (EMPTY.test(text)) return ['empty'];
    if (/^\d{1,9}$/.test(text)) return [`size ${Number(text)}`];
    const own = ONE_TEXT.exec(text)?.[2];
    if (own && !BLANK.test(own))
      return [`text ${own.length} ${own.split(/\s+/).length}`];
    const said = TEXT.exec(text)?.[2];
    if (said !== undefined)
      return said === '' ? ['empty'] : BLANK.test(said) ? ['blank'] : null;
    const root = /^\w*/.exec(text)![0];
    let at = root.length;
    let value: Nothing;
    const member = /^\w+\.\w+(?!\w|\s*\()/.exec(text)?.[0] ?? '';
    const [call = '', name] = /^(?:\w+\.)*?((?:\w+\.)?\w+)\(/.exec(text) ?? [];
    const held = member
      ? valueOfMember(member)
      : call && valueOfMember(`${name.toLowerCase()}()`);
    if (held || held === null) {
      value = held;
      at = member.length || nextSign(text, call.length, ')') + 1;
    } else if (root && !(KEEPS.test(root) && text[at] === '('))
      value = valueOfName(root);
    else {
      const inside = insideOf(text, at);
      at += inside.length + 2;
      const loop = root ? null : cutAt(inside, /\sfor\s/);
      const list = loop && cutAt(loop[1], /\sin\s/)?.[1];
      const all = root ? inside : list && (cutAt(list, /\sif\s/)?.[0] ?? list);
      if (all && truthOf(all, depth + 1) === false) value = ['empty'];
      else if (all) value = root === 'len' ? sizeOf(go(all)) : null;
      else
        value = /^\([^,]*$/.test(outside(text.slice(0, at)))
          ? go(inside)
          : null;
    }
    // `.get("text", "").strip()`, `["text"]`
    while (value && at < text.length) {
      const from = at;
      const [step, name] = /^\s*\.\s*(\w+)|^\s*\[/.exec(text.slice(at)) ?? [];
      if (!step) return null;
      if (name) at += step.length;
      const isCall = !name || /^\s*\(/.test(text.slice(at, at + 9));
      if (isCall) at = nextSign(text, at, name ? '(' : '[');
      const inside = isCall ? insideOf(text, at) : '';
      if (isCall) at += inside.length + 2;
      if (!isNothing(value)) {
        const asked = text.slice(from, at);
        value = joinAll(value.map((kind) => askText(kind, asked, name)));
        continue;
      }
      if (name && isCall && !CUTS.test(name) && !SAME.test(name))
        if (!WHOLE.test(name)) return null;
      if (name && WHOLE.test(name)) continue;
      // `state.get("notes", ["start"])` where there may be no notes.
      const isAsked = isCall && /^(?:get|pop)$/.test(name ?? '');
      const other = isAsked ? piecesOf(inside)[1] : undefined;
      const instead = other ? go(other) : (['none'] as const);
      value = joinAll(
        value.map((kind): Nothing => {
          const own = kind.replace('in-', '') as Kind;
          if (isAsked && kind === 'empty') return instead;
          if (isAsked && kind !== own) return join([own], instead);
          return [own === 'blank' && CUTS.test(name ?? '') ? 'empty' : own];
        })
      );
    }
    return value;
  };
  /** What `len(…)` gives for a value. */
  const sizeOf = (value: Nothing): Nothing =>
    value &&
    joinAll(
      value.map((kind) => {
        const size = lengthOf(kind);
        return size === null ? null : [size ? `size ${size}` : 'empty'];
      })
    );

  /** What `left` compared with `right` gives. */
  const compare = (
    [left, right, sign]: [string, string, string],
    depth: number
  ): boolean | null => {
    const own = valueOf(left, depth);
    if (!own) return null;
    const how = sign.replace(/\s+/g, ' ');
    if (/^(?:is not|not in|!=)$/.test(how)) {
      const same = { 'is not': 'is', 'not in': 'in', '!=': '==' }[how]!;
      return not(compare([left, right, same], depth));
    }
    const to = right.trim();
    if (how === 'is')
      return to === 'None' ? agree(own, (kind) => kind === 'none') : null;
    if (how === 'in') {
      const all = /^[([{]/.test(to) ? piecesOf(insideOf(to, 0)) : [];
      const known = all.flatMap((piece) => valueOf(piece, depth) ?? []);
      return isNothing(own) && own.every((kind) => known.includes(kind))
        ? true
        : null;
    }
    const [limit, ...others] = valueOf(to, depth) ?? [];
    const isOne = others.length === 0 && /^(?:size\b|empty$)/.test(limit);
    const n = NUMBER.test(to)
      ? Number(to)
      : isOne
        ? lengthOf(limit)
        : numberOfName(to);
    const isSize = own.every((kind) => /^(?:size\b|empty$)/.test(kind));
    if (how !== '==' || (isSize && !isNothing(own))) {
      if (n === null || !isSize) return null;
      return agree(own.map(lengthOf), (size) => {
        const by = size! - n;
        return {
          '==': !by,
          '<': by < 0,
          '<=': by <= 0,
          '>': by > 0,
          '>=': by >= 0,
        }[how]!;
      });
    }
    const other = valueOf(to, depth);
    if (!other) return TEXT.test(to) || NUMBER.test(to) ? false : null;
    return agree(
      own.flatMap((a) => other.map((b) => [a, b])),
      ([a, b]) => {
        const isAlike = a === b || (SIZE.test(a) && SIZE.test(b));
        return isAlike && (a === 'blank' || SIZE.test(a)) ? null : isAlike;
      }
    );
  };

  /** What a condition gives. */
  const truthOf = (code: string, depth = 0): boolean | null => {
    const text = code.trim();
    if (text.length > MAX_TEXT || depth > MAX_DEPTH) return null;
    const go = (part: string) => truthOf(part, depth + 1);
    for (const word of ['or', 'and']) {
      const sides = cutAt(text, new RegExp(`\\s${word}\\s`));
      if (!sides) continue;
      const [a, b] = [go(sides[0]), go(sides[1])];
      const wins = word === 'or';
      return a === wins || b === wins ? wins : a === b ? a : null;
    }
    const denied = /^not\b/.exec(text)?.[0];
    if (denied) return not(go(text.slice(denied.length)));
    if (text === 'True') return true;
    if (text[0] === '(' && insideOf(text, 0).length + 2 === text.length)
      return text === '()' ? false : go(text.slice(1, -1));
    const sides = cutAt(text, COMPARES);
    if (sides) return compare(sides, depth + 1);
    const value = valueOf(text, depth + 1);
    return value && agree(value, isThere);
  };
  return { valueOf, truthOf };
}
