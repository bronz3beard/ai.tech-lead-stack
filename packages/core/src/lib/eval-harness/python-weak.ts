/**
 * What a line of a Python eval makes of an answer: a check that only looks
 * whether there is one (`assert a`, `len(a) > 0`, `isinstance(a, str)`) says
 * nothing about it, for any answer passes. Pure.
 */
import { insideOf, outside, piecesOf } from './python-nothing';
import { type Found, nextSign, type Piece } from './python-uses';

/** What a name holds: the whole answer, a list of answers, how long one is, a
 * part of it (`a.is_refund`); something that keeps it under a key or in a member,
 * or a list of those (`row`), or has such a one under each of its keys (`table`);
 * or only whether there is one, a number that is made of that, and a list of
 * those that are there, or are not (`picked`). */
export type Kind =
  | 'whole'
  | 'list'
  | 'length'
  | 'part'
  | 'row'
  | 'table'
  | 'there'
  | 'count'
  | 'picked';
/** What a check says when it holds. */
type Says = 'there' | 'none' | null;
interface Value {
  kind: Kind;
  says: Says;
}
/** Whether an eval judges an answer, or only looks whether there is one. */
export type Judged = 'sure' | 'weak' | null;
export const isOnlyThere = (kind: Kind) =>
  /^(?:there|count|picked)$/.test(kind);

const isRowed = (kind: Kind) => kind === 'row' || kind === 'table';
/** What a loop gets of a list. */
const EACH_OF: Partial<Record<Kind, Kind>> = { list: 'whole', table: 'row' };
/** They say how many there are, or are not. */
const isNumber = (kind: Kind) => kind === 'count' || kind === 'picked';

/** What becomes of an answer in one line. */
export interface Reading {
  /** Whether the line asks more of it than that there is one. */
  isMore: boolean;
  /** Whether it says that there is one, and whether something depends on that. */
  isSaid: boolean;
  isAsked: boolean;
  /** What each call around it gets, the innermost first; null when the call is
   * only there to say that. */
  into: (Kind | null)[];
  /** What the names of a loop over it get. */
  over: Kind | null;
  /** What the line gives on; null when that is seen somewhere else. */
  gives: Kind | null;
  /** Under which keys and parameters the line keeps it, and as what. */
  keys: [string, Kind][];
  /** The names that get it inside the line: `(a := ask("q"))`. */
  names: [string, Kind][];
  /** The functions that get each part of it, and at which place or by which
   * name. */
  each: { name: string; kind: Kind; at?: number | string }[];
  /** The calls that get what it keeps by its names: `right(**row)`. */
  spread: number[];
}

/** Members and keys that hold the whole answer; any other one is a part. */
const WHOLE =
  /^(?:texts?|contents?|outputs?|output_(?:text|parsed)|messages?|choices|candidates|parts|delta|answers?|actual(?:_output)?|responses?|repl(?:y|ies)|results?|completions?|data|body|raw|root|str|values|i?loc)$/;
/** `a.is_refund`, `has_refund(…)` */
export const YES_NO =
  /^(?:is|has|had|was|are|can|could|should|does|did|needs?|may|must|will|contains?|allows?)(?:_|$)/;
/** They ask something of the text. */
const ASKS =
  /^(?:startswith|endswith|count|r?find|r?index|search|match|fullmatch|eq|ne|[lg][te]|equals|between|is(?:in|digit|alpha|alnum|numeric|decimal|upper|lower|subset|superset|disjoint))$/;
/** `a=` and `"a":` before a value */
const KEY = /^\s*(?:(\w+)\s*=(?!=)|(["'])[^"']*\2\s*:)/;
/** What stands between the last `for` and a place in the same loop. */
const OF_LOOP = /(?<![.\w])for\s(?![\s\S]*(?<![.\w])for\s)([\w\s,()*]*)$/;
/** `lambda a, b:` */
const LAMBDA = /(?<![.\w])lambda\b[^:]{0,300}:/g;
const CUTS = /^r?(?:split|partition)$/;
/** `a.mentions("Paris")`, `a.similarity(want)` */
const JUDGES =
  /mention|similar|distance|agree|pass|check|verif|valid|match|equal|contain|includ|correct|compar|cites|covers|scor|grad|judg/;
/** Of pandas: `df["got"].notna()`. */
const IS_NA = /^(isna|isnull|isspace)$|^(?:notna|notnull)$/;
/** They give each part of a list to the function that they get. */
const EACH =
  /^(?:map|imap(?:_unordered)?|starmap|apply|applymap|filter|filterfalse|reduce)$/;
/** Functions of Python that give the text on. */
const SAME = /^(?:str(?:\.\w+)?|repr|int|float|list|tuple)$/;
/** `a.b.c` */
const CHAIN = /\.?\s{0,9}[A-Za-z_]\w*(?:\s{0,9}\.\s{0,9}[A-Za-z_]\w*)*/y;
const MEMBER = /\s{0,9}\.\s{0,9}([A-Za-z_]\w*)/y;

const NOTHING = String.raw`(?:None|""|''|\[\]|\(\)|\{\})`;
/** With `@` in the place of the answer. */
const IS_NOTHING = new RegExp(
  `^(?:@\\s*(is(?:\\s+not)?\\b|[!=]=)\\s*${NOTHING}|${NOTHING}\\s*([!=]=)\\s*@)$`
);
/** `not in (None, "")` */
const IN_NOTHING = /^\s*(not\s+)?in\s*[([{]\s*(?:(?:None|""|'')[\s,]*)+[)\]}]/;
const HAS_LENGTH = /^@\s*([<>]=?|[!=]=)\s*([01])$/;
const LENGTH_IS = /^([01])\s*([<>]=?|[!=]=)\s*@$/;
const IS_TEXT = /^@\s*(is(?:\s+not)?\b|[!=]=)\s*(?:str|type\(\))$/;
/** `@ == want`, `want == @`: what is left without this is the value. */
const TO_VALUE =
  /^@\s*(?:is(?:\s+not)?\b|[!=]=)|(?:\bis(?:\s+not)?|[!=]=)\s*@$/;
const COMPARES = /[=!<>]=|[<>&|]|(?<![.\w])(?:in|is)\b/;
const WRITTEN = /^(?:True|False|None|[\d.]+|[a-zA-Z]{0,2}(?:"[^"]*"|'[^']*'))$/;
const TURNED: Readonly<Record<string, string>> = {
  '<': '>',
  '>': '<',
  '<=': '>=',
  '>=': '<=',
};
const THERE_IS = /^(?:>0|>=1|!=0)$/;
const THERE_IS_NONE = /^(?:<=0|<1|==0)$/;

const turned = (says: Says): Says =>
  says && (says === 'there' ? 'none' : 'there');
/** Of pandas: they leave the keys as they are, or give new ones. */
const SAME_KEYS = /^(?:values|i?loc|i?at|__dict__)$/;
const NEW_KEYS = /^(?:rename|set_axis|melt|pivot(?:_table)?|stack|unstack)$/;
/** `df.query("got != want")` */
const ASKS_ROWS = /^(?:query|eval|compare)$/;
/** They keep a value under the name that it comes by: `row.update(got=a)`. */
const KEEPS = /^(?:dict|update|assign)$/;
/** A key and nothing else in its brackets. */
const ONE_KEY = /^\s*[a-zA-Z]{0,2}(?:"[^"]*"|'[^']*')\s*$/;
/** What a name with more than one kind of value is taken for. */
const KINDS: readonly Kind[] = [
  'whole',
  'list',
  'row',
  'table',
  'part',
  'length',
  'there',
  'count',
  'picked',
];
/** Methods of a pattern, and of a type of pydantic. */
const ASKS_BY = /^(?:search|match|fullmatch|find(?:all|iter)|validate_python)$/;
/** `r"\S"`, `.+`: each text fits. */
const ANY_TEXT = /^\^?(?:\.|\\[Sw]|\[\\s\\S\])[+*]?\$?$/;
export const isAnyText = ({ text }: { text: string }) => ANY_TEXT.test(text);
/** Of both, for a length. */
const OVER_NONE = /^(?:\.is_)?greater_than(?:\(0\)|_or_equal_to\(1\))\s*$/;
/** `@ > ""` */
const IS_MORE = /^(?:@\s*>\s*(?:""|'')|(?:""|'')\s*<\s*@)$/;
/** Of PyHamcrest: `not_none()`, `is_not(empty())`, `instance_of(str)`. */
const MATCHER =
  /^(?:is_\()?(?:not_none\(\)|(?:is_not|not_)\((?:(?:none|empty)\(\)|None|""|'')\)|(?:instance_of|is_a)\(str\))\)?$/;
/** Of assertpy, behind the call: `.is_not_none()`. */
const FLUENT =
  /^(?:\.(?:(?:is_not_(?:none|empty)|is_true)\(\)|is_(?:instance|type)_of\(str\)))+\s*$/;
/** A line below that ends the run: `raise …`, `sys.exit(1)`. */
const FAILS =
  /^\s*(?:raise\b|(?:sys\.|os\.)?_?exit\s*\(|quit\s*\(|assert\s+False\b)/m;
/** What it may do without judging. */
const GOES_ON =
  /^\s*(?:continue|pass|break|print\b.*|return|\w+\s*=(?!=).*)\s*$/;

/** The calls of `unittest`, with what they say of the answer. */
const ASSERTS: Readonly<Record<string, (v: Value, to: string) => boolean>> = {
  assertTrue: ({ says }) => says !== 'none',
  assertFalse: ({ kind, says }) =>
    says === 'none' || (says === null && /^(?:there|count)$/.test(kind)),
  assertIsNotNone: () => true,
  assertIsNot: (_, to) => to === 'None',
  assertNotEqual: ({ kind }, to) =>
    kind === 'length' ? to === '0' : /^(?:None|""|'')$/.test(to),
  assertIsInstance: (_, to) => to === 'str',
  assertGreater: ({ kind }, to) => kind === 'length' && to === '0',
  assertGreaterEqual: ({ kind }, to) => kind === 'length' && to === '1',
};

/** Whether a loop names something at a place, or has its list there. */
export function loopAt(text: string, at: number): 'name' | 'list' | null {
  const said = OF_LOOP.exec(text.slice(Math.max(0, at - 310), at))?.[1];
  if (said === undefined) return null;
  if (!/\bin\b/.test(said)) return 'name';
  return /\bin\s*$/.test(said) ? 'list' : null;
}

/** Whether a function gives a yes or no: then `assert` of it says what the
 * answer has to be. */
export function givesYesNo(name: string, lines: readonly { text: string }[]) {
  return (
    YES_NO.test(name) ||
    lines.some(({ text }) => {
      if (/^\s*(?:async\s+)?def\b/.test(text))
        return /->\s*bool\s*:\s*$/.test(text);
      const given = /^\s*return\b([\s\S]*)$/.exec(text)?.[1];
      if (!given || /(?<![.\w])(?:for|if)\b/.test(given)) return false;
      const last = /\.\s{0,9}(\w+)\s{0,9}(?:\([^()]*\))?\s*$/.exec(given)?.[1];
      return (
        COMPARES.test(outside(given)) ||
        /^\s*(?:not|True|False)\b/.test(given) ||
        (!!last && (YES_NO.test(last) || ASKS.test(last)))
      );
    })
  );
}

export function readAnswer({
  text,
  own: { use, piece, end },
  start,
  rest,
  kind,
  word,
  next,
  keys,
  textIn,
  isRead,
  doesHold,
  takesAny,
  isMade,
  isOwn,
  isPickedBy,
}: {
  text: string;
  /** Where the answer stands, and what is asked of it there: `strip` of
   * `a.strip()`. */
  own: Found;
  rest: readonly string[];
  kind: Kind;
  /** Behind `a.b =`. */
  start: number;
  /** `if` of `if a:` */
  word: string;
  /** The lines under it. */
  next: string;
  /** What the eval keeps under a key. */
  keys: ReadonlyMap<string, ReadonlySet<Kind>>;
  /** The string in a part of the line. */
  textIn: (from: number, to: number) => string | undefined;
  /** Whether what a call gives is seen in the function itself. */
  isRead: (call: number) => boolean;
  /** Whether a call only holds what it gets, or shows it. */
  doesHold: (call: number) => boolean;
  /** Whether a call asks a pattern, or a type, that each text fits. */
  takesAny: (call: number) => boolean;
  /** Whether a call makes an object of a class. */
  isMade: (call: number) => boolean;
  /** Whether a function is written in the repository. */
  isOwn: (name: string) => boolean;
  /** Whether it is a list of the answers that are there, or of the others:
   * `[a for a in answers if not a]`. */
  isPickedBy: boolean;
}): Reading {
  const reading: Reading = {
    isMore: false,
    isSaid: false,
    isAsked: false,
    into: [],
    over: null,
    gives: null,
    keys: [],
    names: [],
    each: [],
    spread: [],
  };
  let value: Value | null = { kind, says: null };
  /** `[a for a in answers if a]`, `a if a else ""`: no score comes of it. */
  let isPicked = false;
  const weak = (says: Says): Value => {
    reading.isSaid = true;
    return { kind: 'there', says };
  };

  /** Whether the last key was none that the eval keeps an answer under: `c["q"]`,
   * or the first one of `by_id["a"]["got"]`. */
  let isLost = false;
  /** A member, or a key, of a value. */
  const partOf = (name: string): Value | null => {
    const kept = keys.get(name);
    if (value?.kind === 'table') return { kind: 'row', says: null };
    if (value?.kind === 'row') {
      if (SAME_KEYS.test(name)) return value;
      const kind = KINDS.find((k) => kept?.has(k));
      isLost = !kind;
      return kind ? { kind, says: null } : value;
    }
    if (kept && !(kept.has(kind) || kept.has('whole'))) return null;
    // `answers["q"]`
    if (value?.kind === 'list') return { kind: 'whole', says: null };
    return kept || WHOLE.test(name) ? value : { kind: 'part', says: null };
  };
  /** What a call gives that hands each part of an open value to `by`; `at` is
   * the parameter that gets it. */
  const readEach = (call: string, by: string, at?: number): Value | null => {
    const kind = EACH_OF[value!.kind] ?? value!.kind;
    const isPick = call.startsWith('filter');
    const own = /^lambda\b([^:]{0,300}):/.exec(by)?.[1].match(/\w+/g);
    if (own || isOwn(by)) {
      for (const [i, name] of (own ?? []).entries())
        if (at === undefined || i === at) reading.names.push([name, kind]);
      if (!own) reading.each.push({ name: by, kind, at });
      // What the function gives is seen in the function.
      return isPick ? value : null;
    }
    const isRow = isRowed(kind);
    if (/^(?:bool|None)$/.test(by)) {
      if (isPick) return value;
      return isRow ? null : weak('there');
    }
    if (by === 'len' && !isRow) return { kind: 'length', says: null };
    return SAME.test(by) ? value : { kind: 'part', says: null };
  };
  /** Goes on behind the members, calls and keys from `at` on. */
  const readMembers = (at: number, names: readonly string[]): number => {
    const end = readChain(at, names);
    if (isLost) value = null;
    isLost = false;
    return end;
  };
  const readChain = (at: number, names: readonly string[]): number => {
    let isCut = false;
    let last = names.at(-1);
    const isRow = () => !!value && isRowed(value.kind);
    const isOpen = () => value && /^(?:whole|list|row|table)$/.test(value.kind);
    const take = (name: string, isCalled: boolean) => {
      if (!isOpen()) return;
      if (!isCalled) value = partOf(name);
      else if (YES_NO.test(name) || ASKS.test(name) || JUDGES.test(name))
        value = { kind: 'part', says: null };
      else if (isRow() && ASKS_ROWS.test(name))
        value = { kind: 'part', says: null };
      else if (isRow() && NEW_KEYS.test(name))
        value = { kind: 'list', says: null };
      const na = isCalled && IS_NA.exec(name);
      if (na) value = weak(na[1] ? 'none' : 'there');
      if (isCalled && name === 'len') value = { kind: 'length', says: null };
      isCut = CUTS.test(name);
    };
    for (const name of names.slice(0, -1)) take(name, false);
    for (;;) {
      const sign =
        text[at + /^\s{0,9}/.exec(text.slice(at, at + 9))![0].length];
      if (sign === '(') {
        const open = text.indexOf('(', at);
        const name = last;
        last = undefined;
        at = nextSign(text, open + 1, ')') + 1;
        const key =
          name === 'get' || (name === 'pop' && isRow())
            ? textIn(open, at)
            : undefined;
        const [by = ''] = piecesOf(insideOf(text, open)).map((p) => p.trim());
        if (key !== undefined && isOpen()) value = partOf(key);
        else if (name && EACH.test(name) && value && (isOpen() || isOwn(by)))
          value = readEach(name, by, 0);
        else if (name) take(name, true);
        continue;
      }
      if (last) take(last, false);
      last = undefined;
      if (sign === '[') {
        const open = text.indexOf('[', at);
        const inside = insideOf(text, open);
        const key = ONE_KEY.test(inside)
          ? textIn(open, open + inside.length + 1)
          : undefined;
        at = open + inside.length + 2;
        if (!isOpen()) continue;
        if (key !== undefined) value = partOf(key);
        else if (isCut && inside.trim() !== '0')
          value = { kind: 'part', says: null };
        else if (value?.kind === 'table') value = { kind: 'row', says: null };
        else if (value?.kind !== 'row' && !outside(inside).includes(':'))
          value = { kind: 'whole', says: null };
        continue;
      }
      MEMBER.lastIndex = at;
      const found = MEMBER.exec(text);
      // `_, end = a.split("Answer:")`: there may be no such part.
      if (!found && isCut && isOpen() && text.slice(0, start).includes(','))
        value = { kind: 'part', says: null };
      if (!found) return at;
      last = found[1];
      at = MEMBER.lastIndex;
    }
  };

  /** What is said of a value in a piece between `and`, `or`, `if` and `else`. */
  const readClaim = (said: string, own: Value): Value => {
    const nots = /^(?:\s*not\b)*/.exec(said)![0].match(/not/g)?.length ?? 0;
    const claim = said.replace(/^(?:\s*not\b)*/, '').trim();
    const finish = (v: Value) =>
      nots % 2 === 1 ? { ...v, says: turned(v.says) } : v;
    const says = (sign: string): Says =>
      /not|!/.test(sign) ? 'there' : 'none';
    if (claim === '@') {
      if (nots === 0) return own;
      if (own.kind === 'part' || isRowed(own.kind)) return own;
      return finish(weak(isNumber(own.kind) ? null : (own.says ?? 'there')));
    }
    if (own.kind === 'part' || !COMPARES.test(claim))
      return own.kind === 'there' ? { kind: 'count', says: null } : own;
    if (isOnlyThere(own.kind)) {
      const to = claim.replace(TO_VALUE, '').trim();
      const isNone = WRITTEN.test(to) || IS_NOTHING.test(claim);
      // It is known for which questions there is one.
      if (own.kind !== 'count' && to !== claim && !isNone)
        reading.isMore = true;
      const isTurned = /^(?:False|0)$/.test(to) !== /\bnot\b|!=/.test(claim);
      return finish(weak(isTurned ? turned(own.says) : own.says));
    }
    const nothing = IS_NOTHING.exec(claim);
    // `if "got" not in row:`
    if (isRowed(own.kind) && (nothing || /\bin\s+@$/.test(claim))) return own;
    if (nothing) return finish(weak(says(nothing[1] ?? nothing[2])));
    if (IS_MORE.test(claim)) return finish(weak('there'));
    const type = IS_TEXT.exec(claim);
    if (type) return finish(weak(turned(says(type[1]))));
    if (own.kind === 'length') {
      const [, sign, size] = HAS_LENGTH.exec(claim) ?? [];
      const [, from, by] = LENGTH_IS.exec(claim) ?? [];
      const is = sign ? sign + size : by ? (TURNED[by] ?? by) + from : '';
      if (THERE_IS.test(is)) return finish(weak('there'));
      if (THERE_IS_NONE.test(is)) return finish(weak('none'));
    }
    reading.isMore = true;
    return { kind: 'part', says: null };
  };

  /** What the code around a value in one pair of brackets makes of it; the value
   * starts at `at`. */
  const readPiece = (before: string, after: string, at: number) => {
    if (!value) return;
    const left = outside(before);
    const right = outside(
      after.replace(IN_NOTHING, (_, not) => ` is ${not ?? ''}None `)
    );
    const words = [
      ...left.matchAll(
        /(?<![.\w])(if|elif|while|else|and|or|for|assert|return|yield|await|raise)\b/g
      ),
    ];
    const by = words.at(-1);
    const loop = loopAt(text, at);
    if (loop || by?.[1] === 'for') {
      // `for @ in answers` only names it.
      if (loop === 'list' && value.kind !== 'picked')
        reading.over = EACH_OF[value.kind] ?? value.kind;
      value = null;
      return;
    }
    const from = Math.max(
      by ? by.index + by[0].length : 0,
      left.lastIndexOf(',') + 1
    );
    const behind = /(?<![.\w])(?:if|else|and|or|for)\b|,|:\s*$/.exec(right);
    const claim = `${left.slice(from)}@${right.slice(0, behind?.index ?? right.length)}`;
    value = readClaim(claim, value);
    const ruling = words.filter((w) => !/^(?:and|or)$/.test(w[1])).at(-1);
    const isTested =
      behind?.[0] === 'and' || /^(?:if|elif|while)$/.test(ruling?.[1] ?? '');
    if (ruling?.[1] === 'if') {
      const [made] = before.slice(0, ruling.index).split(/\bfor\b/);
      isPicked ||= !WRITTEN.test(made.replace(/^\s*return\b/, '').trim());
    }
    // `a or fail()`
    if (
      behind?.[0] === 'or' &&
      /^or\s+[\w.]+\(/.test(right.slice(behind.index))
    )
      reading.isAsked = true;
    // `1 if rows else 0`
    if (isTested && isRowed(value.kind)) {
      value = null;
      return;
    }
    if (isTested && !/^(?:part|there)$/.test(value.kind))
      value = weak(isNumber(value.kind) ? null : 'there');
    // `[a for a in answers if not a]`
    if (
      ruling?.[1] === 'if' &&
      value.kind === 'there' &&
      /(?<![.\w])(?:for|in)\b/.test(left.slice(0, ruling.index))
    )
      value = { kind: 'picked', says: null };
    // `ask(q) for q in cases`
    if (value.kind === 'whole' && /(?<![.\w])for\b/.test(right))
      value = { kind: 'list', says: null };
  };

  /** What a call gives for a value; it opens at `open`. */
  const readCall = (name: string, open: number, at: number) => {
    const { into } = reading;
    if (!value || value.kind === 'part') {
      into.push(value && value.kind);
      if (isRead(open)) value = null;
      return;
    }
    const last = name.split('.').at(-1)!;
    const all = piecesOf(insideOf(text, open)).map((p) => p.trim());
    const isFirst = nextSign(text, open + 1, ',)') >= at;
    const to = (isFirst ? all[1] : all[0]) ?? '';
    const isOnly = isOnlyThere(value.kind);
    const isSize = value.kind === 'length' || isOnly;
    const isRow = isRowed(value.kind);
    const answer = (v: Value | null) => {
      into.push(null);
      value = v;
    };
    if (isRow && /^(?:len|bool|all|any|isinstance|type)$/.test(last))
      return answer(null);
    // `right(**row)`
    if (isRow && isRead(open) && /\*\*\s*$/.test(text.slice(open, at))) {
      reading.spread.push(open);
      return answer(null);
    }
    if (isRow && /^(?:str|repr|dumps)$/.test(last))
      return answer({ kind: 'whole', says: null });
    if (last === 'len')
      return answer(
        value.kind === 'whole' || value.kind === 'length'
          ? { kind: 'length', says: null }
          : { kind: 'count', says: null }
      );
    if (/^(?:bool|all|any)$/.test(last))
      return answer(weak(isOnly ? value.says : 'there'));
    if (last === 'isinstance' && /^\(?\s*str\s*,?\s*\)?$/.test(to))
      return answer(weak('there'));
    if (last === 'type' && value.kind === 'whole') return answer(value);
    if (EACH.test(last) && !isFirst && !isSize) {
      const place = outside(text.slice(open + 1, at)).split(',').length - 2;
      const to = last === 'reduce' ? 1 : last === 'starmap' ? undefined : place;
      return answer(readEach(last, all[0], to));
    }
    const pattern = isFirst
      ? undefined
      : textIn(open, open + all[0].length + 3);
    const isAny =
      (pattern !== undefined && ANY_TEXT.test(pattern)) ||
      (ASKS_BY.test(last) && takesAny(open));
    // What it gives is the text, or nothing.
    if (isAny && /^(?:search|match|fullmatch)$/.test(last) && !isSize)
      return answer(value);
    if (isAny && last === 'validate_python') {
      reading.isSaid = reading.isAsked = true;
      return answer(value);
    }
    if (last === 'cast' && !isFirst) return answer(value);
    const end = nextSign(text, open + 1, ')') + 1;
    if (/^(?:has|get)attr$/.test(last) && isFirst) {
      const member = textIn(nextSign(text, open + 1, ','), end);
      if (member && isRow)
        return answer(last === 'hasattr' ? null : partOf(member));
      if (member && WHOLE.test(member))
        return answer(last === 'hasattr' ? weak('there') : value);
    }
    if (last === 'assert_that' && isFirst && !isOnly) {
      const claim = to || text.slice(end);
      const isLength = value.kind === 'length' && OVER_NONE.test(claim);
      if (isLength || (to ? MATCHER : FLUENT).test(claim)) {
        reading.isAsked = true;
        return answer(weak(null));
      }
    }
    // `re.findall(r"\d+", a)`, `LABELS.get(a)`
    const isLookedUp =
      (!isAny && /^find(?:all|iter)$/.test(last)) ||
      (isFirst && last === 'get');
    if (isLookedUp && !isOnly) {
      into.push(value.kind);
      value = { kind: 'part', says: null };
      return;
    }
    if (/^assert[A-Z]/.test(last)) {
      const isKnown =
        value.kind === 'there' &&
        /(?:Equals?|Is)$/.test(last) &&
        !WRITTEN.test(to);
      const isFine =
        last in ASSERTS && last !== 'assertNotEqual'
          ? ASSERTS[last](value, to)
          : isOnly
            ? !isKnown
            : ASSERTS[last]?.(value, to);
      if (isFine && isRow) return answer(null);
      if (isFine) reading.isAsked = true;
      if (isFine) return answer(weak(null));
      reading.isMore = true;
      into.push(value.kind);
      return;
    }
    into.push(value.kind);
    if (isRead(open)) value = null;
    else if (isOnly) {
      if (!doesHold(open)) reading.isAsked = true;
      value = /^(?:list|tuple|set|sorted|int|float)$/.test(last)
        ? value
        : { kind: 'count', says: null };
    } else if (value.kind === 'list' && /^(?:join|dumps|str)$/.test(last))
      value = { kind: 'whole', says: null };
    // `len(set(answers)) == 1`: they are all the same
    else if (value.kind === 'list' && last === 'set')
      value = { kind: 'part', says: null };
    else if (/^(?:map|gather)$/.test(last) && !isRow)
      value = { kind: 'list', says: null };
    else if (!doesHold(open)) value = { ...value, says: null };
  };

  const heads = [...text.matchAll(LAMBDA)].map(({ index, 0: head }) => ({
    from: index,
    to: index + head.length,
  }));
  if (heads.some((h) => h.from < use.at && use.at < h.to)) return reading;
  CHAIN.lastIndex = use.at;
  CHAIN.exec(text);
  let from = use.at;
  let to = readMembers(Math.min(CHAIN.lastIndex || end, piece.to), rest);
  if (rest.length === 0 && use.isCalled) to = Math.max(to, end);
  const isAsked = /^(?:if|elif|while)$/.test(word) || /^\s*assert\b/.test(text);
  for (let p: Piece = piece; ;) {
    const { outer, within } = p;
    const body = heads.findLast((h) => h.to <= from)?.to ?? 0;
    let head = text.slice(Math.max(p.from, outer ? 0 : start, body), from);
    const key = outer && KEY.exec(head);
    const name = /(?<!\w)(\w+)\s{0,9}:=\s*$/.exec(head)?.[1];
    if (name) head = head.slice(0, head.lastIndexOf(name));
    else if (key) head = head.slice(key[0].length);
    readPiece(head, text.slice(to, p.to), from);
    const now = value as Value | null;
    const under = key && (key[1] ?? (key[2] && textIn(p.from, from)));
    if (now && name) reading.names.push([name, now.kind]);
    if (now && under) reading.keys.push([under, now.kind]);
    if (!outer) break;
    const isCall = within !== null && within !== outer.piece.within;
    if (isCall) {
      if (under && value && KEEPS.test(within.name.split('.').at(-1)!))
        value = { kind: 'row', says: null };
      readCall(within.name, within.at, from);
      if (value && isMade(within.at)) value = { kind: 'row', says: null };
    } else if (under && value && text[outer.from] === '{')
      value = { kind: 'row', says: null };
    // `{c["id"]: c for c in cases}`
    else if (value?.kind === 'row' && text[outer.from] === '{') {
      if (outside(head).trimEnd().endsWith(':'))
        value = { kind: 'table', says: null };
    } else if ((value as Value | null)?.kind === 'whole') {
      // `[a]` is a list, `LABELS[a]` looks it up.
      const kind = text[outer.from] === '[' ? 'list' : 'part';
      if (/[\w[]/.test(text[outer.from])) value = { kind, says: null };
    }
    from = outer.from;
    to = readMembers(outer.to, []);
    p = outer.piece;
  }

  const last = value as Value | null;
  if (last && isAsked && last.kind !== 'part' && !isRowed(last.kind)) {
    const isIf = word !== '';
    // There is to be none: `assert not a`, `if a is not None: raise …`
    reading.isMore ||= isIf
      ? last.says === 'there' && FAILS.test(next)
      : last.says === 'none' && !isPickedBy;
    reading.isSaid = true;
    reading.isAsked ||=
      !isIf || !next.split('\n').every((line) => GOES_ON.test(line));
  }
  if (word === 'match') reading.isMore = true;
  reading.isAsked ||= reading.isSaid && word === '' && !isPicked;
  reading.gives = last && last.kind;
  if (/[-+*/|&]=\s*$/.test(text.slice(0, start)) && reading.gives === 'there')
    reading.gives = 'count';
  return reading;
}
