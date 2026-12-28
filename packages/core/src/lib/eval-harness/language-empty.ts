/**
 * Whether a test gives a function only an empty value, with which it may end
 * before it comes to the AI call, as in `if (text.isEmpty()) return "";`. For
 * the languages that are not parsed. Read with text patterns. Pure.
 */
import {
  around,
  assignmentIn,
  callsIn,
  conditionOf,
} from './language-expressions';
import { statementAt } from './language-shown';
import {
  type Code,
  closing,
  type Fn,
  type Param,
  split,
} from './language-statements';
import { LEAVES } from './language-ways';

/** No person writes more of them: signs before the call in one function, signs
 * of its arguments, values of one name or calls of one helper. */
const MAX_SIZE = 20_000;
const MAX_ARGS = 4_000;
const MAX_VALUES = 50;
/** Values of one field in all tables of a file. */
const MAX_CELLS = 1_000;
/** Functions that hand a value on to each other before it is asked for. */
const MAX_DEPTH = 5;

/** Nothing at all, or a text or a list with nothing in it. */
const KINDS = ['none', 'text', 'list'] as const;
type Kind = (typeof KINDS)[number];
/** A parameter that may end a function when it is empty. */
export interface Stop {
  index: number;
  name: string;
  /** Those of all its parameters. */
  names: readonly string[];
  kind: Kind;
}
/** Where a function is asked. */
interface Asked {
  code: Code;
  at: number;
  name: string;
  /** Those of the function that is asked. */
  stops: readonly Stop[];
}
/** The code is null in a language that is not read, such as Scala. */
type Open<T extends { code: Code }> = Omit<T, 'code'> & { code: Code | null };

/** The functions of a name in all of the product. */
export type Find = (name: string) => readonly { code: Code; fn: Fn }[];

const NONE =
  /^(?:null|nil|None|undefined|(?:Optional\.|Option::?)[eN]\w+(?:\(\))?)$/;
/** `""`, `[]`, `[]string{}`, `String::new()`, `emptyList()`, `List.of()` */
const BLANK =
  /^(?:(?:new|const)\s+|&)*(?:(["'])(?:\s|\\[nrt])*\1(?:\.\w+\(\))?|(?:<[^<>]*>)?\[\](?:[\w.]+\{\})?|%?\{\}|(?:\w+\.)?empty\w*(?:<[^<>]*>)?\(\)|(?:List|Set|Map)\.of\(\)|(?:String|Vec|HashMap)(?:::|\.)new(?:\(\))?|[sS]tring\.Empty|vec!\[\]|String\(\)|array\(\)|Array\.Empty<\w+>\(\)|\w*List<[^<>]*>\(\))$/;
const IS_TEXT = /^(?:(?:new|const)\s+|&)*(?:["']|[sS]tring\b)/;
/** `List<String>`, `[]Turn`, `array`; not `String` or a class of the product. */
const LISTS =
  /\[|(?:List|Map|Set|Array|Vec|Collection|Sequence|able|ary|array)\b/;
const OF_BLANK = /empty|blank|missing|absent|white/i;
const OF_NONE = /null|nil|none/i;
const THROWS =
  /\b(?:throw|raise|panic!?|abort|bail!|ensure!|fatalError|error)(?!\w)/;
/** Go, Rust and Elixir: a function gives its error back. */
const BARE = /^((?:\w+\.)*\w+[?!]?) (?=[\w@:])([\s\S]*)$/;
const GIVES_ERROR =
  /\b(?:return\b.*\b(?:\w+\.)?(?:errors?\.|Errorf\b|[eE]rr\w*)|Err\s*\()|:error\b/;
/** `text`, `text.trim()`, `text == null ? "" : text.strip()` */
const SAME =
  /^(?:[\s\S]*(?:\?|:|\belse)\s)?[&*$@]*(\w+)(?:\s*[?!]{0,2}\.\s*\w+(?:[?!]?\(\s*\))?)*[?!]?;?$/;
/** One of a list or a text; of an empty one that is none. */
const TAKES_ONE =
  /\.\s*(?:get)?(?:first|last|peek|pop|max|min|single|find|next)(?!Index)\w*/i;
/** What is done for each of a list: `Enum.map(list, fn`, `array_map(`. */
const GOES_OVER = /\bEnum\.|\barray_\w+\(/;
const CHECKS = /valid|check|verif|ensure|require|assert|struct$/i;
const LOGS =
  /^(?:[\w$]+\.)*(?:\w*[lL]og\w*|\w*[pP]rint\w*|puts|pp?|echo|warn\w*|dump|dd|debug\w*|info)!?\b/;
const IS_ELSE = /^(?:else|elsif)\b/;
/** `let a = if text.is_empty() {`, `else if (…) {`, `elsif …` */
const TEST =
  /(?:^|=\s*|\breturn\s+|\belse\s+|\bels)(if|unless)\b\s*([\s\S]*?)(?:\{\}|\bthen\b|,?\s*\bdo\b|$)/;
/** `for (String text : history) {`; over nothing it runs no time and goes on. */
const LOOP = /^(?:await\s+)?for(?:each)?\b/;
/** The names on which something is asked: `text?.let`, `list.forEach`. */
const ON = /(?<![\w.@])([\p{L}_]\w*)[?!]?\s*\./gu;
const CHOOSES = /\b(?:when|cond|case|match|switch)\b/;
const HAS_CHOICE = /\?(?![.\w])|&&|\|\||\?:|\b(?:if|unless|else|then|and|or)\b/;

/** The signs for "not" before a part of a condition. */
const NOTS = /^(?:[\s(]*(?:!|not\b))+/;
const isTurned = (part: string) =>
  (NOTS.exec(part)?.[0].match(/!|not/g) ?? []).length % 2 === 1;
/** Whether a part of a condition holds for a value that is empty; null when
 * nobody can tell. */
function holdsFor(q: {
  part: string;
  kind: Kind;
  isTrue: boolean;
  isAbout: (text: string) => boolean;
}): boolean | null {
  const says = saysFor({ ...q, part: q.part.replace(NOTS, '') });
  return says === null ? null : says !== isTurned(q.part);
}
function saysFor({
  part: source,
  kind,
  isTrue,
  isAbout,
}: Parameters<typeof holdsFor>[0]): boolean | null {
  const part = source
    .trim()
    .replace(/\.(?:[eE]quals|eql\?)\(([^()]*)\)/, ' == $1');
  const m =
    /^([\s\S]*?)\s*([!=]==?|[<>]=?|\bis(?:\s+not)?\b)\s*([\s\S]*?)\)*$/.exec(
      part
    );
  if (m) {
    // `null == text`, `4000 < text.length()`
    const isBehind = isAbout(m[3]) && !isAbout(m[1]);
    const [value, other] = isBehind ? [m[3], m[1]] : [m[1], m[3]];
    // What is empty is small, and `MAX - tokens(text)` is large.
    if (/[<>]/.test(m[2])) {
      const isSmaller = m[2].startsWith('<') !== isBehind;
      return isSmaller !== /\s-\s/.test(value);
    }
    // C#: `text is null or ""`
    const says = other
      .split(/\s+or\s+/)
      .map((x) =>
        NONE.test(x)
          ? kind === 'none'
          : /^(?:""|''|0|\[\]|\{\}|[sS]tring\.Empty)$/.test(x)
            ? true
            : /^["'\d]/.test(x) || kind === 'none'
              ? false
              : null
      );
    const isSo = says.includes(true) || (says.includes(null) ? null : false);
    return isSo === null ? null : isSo !== /!|not/.test(m[2]);
  }
  // `if let text = text`, `is_binary(text)`
  if (/^\(*(?:let|var|case)\b|\bis_(?!nil|null|none|empty)\w+/.test(part))
    return kind !== 'none';
  if (OF_NONE.test(part) || OF_BLANK.test(part)) {
    const says = OF_BLANK.test(part) || kind === 'none';
    return says !== /not|non(?!e)/i.test(part);
  }
  // `text`, `text.present?`, `options["stream"]`, but not `isShort(text)`
  const bare = part.replace(/^\(+|\bisset\(/g, '');
  if (/^[$@]?\w+\)*$/.test(bare)) return kind !== 'none' && isTrue;
  return /^[$@]?\w+\s*[[.?]/.test(bare) ? false : null;
}

const answers = new WeakMap<Fn, Map<string, boolean>>();
/** What a function of the repository may do with an empty value: it `fails`, or
 * it gives back true or false. */
type Wants = 'fails' | boolean;
const WAYS: readonly [Wants | undefined, RegExp][] = [
  [undefined, LEAVES],
  ['fails', GIVES_ERROR],
  [true, /\btrue\b/],
  [false, /\bfalse\b/],
];
/** Whether it may do that; null when nobody can read it. */
function readFor({
  code,
  name,
  given,
  ...q
}: {
  code: Code;
  name: string;
  /** Its arguments, and the place of the empty one. */
  given: { label: string; index: number };
  kind: Kind;
  wants: Wants;
  find: Find;
  depth: number;
}): boolean | null {
  const own = code.named.get(name)?.map((fn) => ({ code, fn }));
  const all = own ?? q.find(name);
  if (!all.length || all.length > MAX_VALUES || q.depth > MAX_DEPTH)
    return null;
  return all.some(({ code, fn }) => {
    const { at, end } = code.statements[fn.index];
    const label = fn.params.findIndex((p) => p.name === given.label);
    const index = label < 0 ? given.index : label;
    // `def check([]), do: {:error, :empty}`
    const args =
      code.syntax === 'elixir'
        ? argumentsAt({ code, at: nameAt(code, fn.index), name })
        : [];
    if (kindOf(args[index] ?? '') === q.kind)
      return [THROWS, GIVES_ERROR].some((x) =>
        x.test(code.text.slice(at, end))
      );
    const param = fn.params[index];
    if (!param) return false;
    const known = answers.get(fn) ?? new Map<string, boolean>();
    answers.set(fn, known);
    const key = [index, q.kind, q.wants].join();
    // One that calls itself ends in no other way for that.
    if (!known.has(key)) known.set(key, false);
    else return known.get(key)!;
    const says = mayEnd({ ...param, ...q, code, fn: fn.index, at: null });
    known.set(key, says);
    return says;
  });
}

/** Whether a function may end before `at` when one parameter is empty. */
function mayEnd({
  code,
  fn,
  at,
  name,
  type,
  kind,
  next,
  wants,
  find,
  depth,
}: Param & {
  code: Code;
  /** Its header, a statement. */
  fn: number;
  /** Null for all of the function: does it fail? */
  at: number | null;
  kind: Kind;
  /** What is asked at `at`. */
  next?: Pick<Asked, 'name' | 'stops'>;
  wants?: Wants;
  find: Find;
  depth: number;
}): boolean {
  const { statements, syntax } = code;
  const { at: top, last } = statements[fn];
  const i = at === null ? last + 1 : statementAt(code, at);
  if ((at ?? statements[last].end) - top > MAX_SIZE) return true;
  const outer = at === null ? [fn] : [i, ...around(statements, i)];
  /** The parameter, and what holds the same value. */
  const same = new Set([name]);
  /** What other functions make of a text: they may fail for an empty one. */
  const made = new Set<string>();
  /** What comes out of an empty list, or out of a loop: no more than that. */
  const little = new Set<string>();
  /** Nobody fails for an empty list, unless it is asked for in so many words. */
  const isList = kind === 'list' || (kind === 'none' && LISTS.test(type));
  const has = (text: string, names: ReadonlySet<string>) =>
    [...text.matchAll(/(?<![\w.@])[\p{L}_]\w*/gu)].some((m) => names.has(m[0]));
  const isAbout = (text: string) =>
    [same, made, little].some((names) => has(text, names));
  const holdsIt = (value: string) => same.has(SAME.exec(value)?.[1] ?? '');
  /** What the functions say that get the value in this code; null when nobody
   * can read one of them. */
  const read = (text: string, wants: Wants): boolean | null => {
    // Ruby, Elixir: `check history`
    const own = isTrue ? text.replace(BARE, '$1($2)') : text;
    const says = callsIn(own).flatMap(({ name, args }) => {
      const all = split(args).map((a) => a.trim());
      const index = all.findIndex((a) => holdsIt(a.replace(LABEL, '')));
      const label = LABEL.exec(all[index])?.[1] ?? '';
      const given = { label, index };
      const q = { code, name, given, kind, wants, find, depth: depth + 1 };
      return index < 0 ? [] : [readFor(q)];
    });
    if (says.includes(true)) return true;
    return says.length === 0 || says.includes(null) ? null : false;
  };
  /** Whether a function may fail for it. One that nobody can read may do so for
   * a text, `parse(text)`, but not for a list or for a part of something larger,
   * `json.Marshal(Body{text})`, unless it is a check. */
  const mayFail = (text: string): boolean => {
    const calls = callsIn(text);
    const last = calls.at(-1);
    const isGiven =
      !last ||
      CHECKS.test(last.name) ||
      isAbout(/^[&*$@]*\w*/.exec(text.slice(last.from))![0]) ||
      split(calls.find((c) => c.from === last.from)!.args).some((a) =>
        [same, made, little].some((x) => x.has(SAME.exec(a.trim())?.[1] ?? ''))
      );
    return read(text, 'fails') ?? (!isList && isGiven);
  };
  /** Remembers what is made of it by functions that may fail for it or not. */
  const learn = (names: readonly string[], source: string) => {
    for (const x of names) (mayFail(source) ? made : little).add(x);
  };
  // An empty text is true there.
  const isTrue = /^(?:ruby|elixir)$/.test(syntax);
  const words = syntax === 'csharp' ? /&&|\|\|/g : /&&|\|\||\b(?:and|or)\b/g;
  /** Whether a test may say `wanted` for the empty value. */
  const maySay = (test: string, wanted: boolean) => {
    const own = test.trim();
    const isWhole = own.startsWith('(') && closing(own, 0) === own.length - 1;
    const parts = (isWhole ? own.slice(1, -1) : own).replace(words, ',');
    return split(parts)
      .filter(isAbout)
      .some((part) => {
        const q = { part, isTrue, isAbout };
        if (has(part, made))
          return holdsFor({ ...q, kind }) !== false || !/[<>]/.test(part);
        const isNone = has(part, little) || TAKES_ONE.test(part);
        const says = holdsFor({ ...q, kind: isNone ? 'none' : kind });
        // `!isStarted(history)`
        if (isList && says === null)
          return read(part, isTurned(part) !== wanted) === true;
        return isList || isNone ? says === wanted : says !== !wanted;
      });
  };
  const [, way] = WAYS.find(([x]) => x === wants)!;
  const ends = (text: string) => way.test(text) || THROWS.test(text);
  for (let n = fn; n < i; n++) {
    const { text, at: from, end, parent } = statements[n];
    if (n === fn) {
      const start = closing(code.text, code.text.indexOf('(', from)) + 1;
      const rest = code.text.slice(start, statements[n + 1]?.at ?? end);
      const guard = /^\s*when\b([\s\S]*?)\s*(?:\bdo|,)?\s*$/.exec(rest);
      if (guard && maySay(guard[1], false)) return true;
      // `fun check(text: String) = require(text.isNotEmpty())`
      if (
        wants !== undefined &&
        n === last &&
        (THROWS.test(rest) || OF_BLANK.test(rest))
      )
        return true;
      continue;
    }
    if (!outer.includes(parent) || !isAbout(text)) continue;
    const isAround = outer.includes(n);
    const c = conditionOf(code, n);
    const other = c ? null : TEST.exec(text);
    if (c || other) {
      const isIf = c?.isIf ?? other?.[1] === 'if';
      const test = c?.test ?? other?.[2] ?? '';
      // Go: `if err := check(text); err != nil {`
      if (c?.first && isAbout(c.first))
        learn(assignmentIn(c.first)?.names ?? [], c.first);
      if (isAround) {
        if (maySay(test, !isIf)) return true;
        continue;
      }
      const isElse = outer.some(
        (o) =>
          o > n &&
          statements[o].parent === parent &&
          IS_ELSE.test(statements[o].text)
      );
      const own = [code.text.slice(from, end), ...(c?.branch ?? [])];
      if ((isElse || own.some(ends)) && maySay(test, isIf)) return true;
      continue;
    }
    // `for line in text.lines()`, `text?.let {`, `switch (text) {`, or an arm
    // before that of the call: `text.isEmpty() -> ""`.
    const isArm = /->|=>/.test(text) && CHOOSES.test(statements[parent].text);
    const isOver = [LOOP, CHOOSES, GOES_OVER].some((x) => x.test(text));
    const isOn = [...text.matchAll(ON)].some((m) => isAbout(m[1]));
    if (isArm || (isAround && (isOver || isOn))) return true;
    if (isAround && (read(text, 'fails') ?? !isList)) return true;
    if (isAround) continue;
    if (LOOP.test(text)) {
      for (const inner of statements.slice(n + 1, statements[n].last + 1))
        for (const x of assignmentIn(inner.text)?.names ?? []) little.add(x);
      continue;
    }
    if (/^(?:switch|case|match|when)\b/.test(text)) {
      if (ends(code.text.slice(from, end))) return true;
      continue;
    }
    const set = assignmentIn(text);
    const right = set?.right.trim() ?? text;
    const own = right.replace(
      wants !== undefined
        ? /^(?:return|await|try!?)\s+/
        : /^(?:await|try!?)\s+/,
      ''
    );
    if (typeof wants === 'boolean' && maySay(own, wants)) return true;
    // `text ?: return ""`, `check(text)?;`, `try check(text)`
    if (ends(own)) return true;
    const says = read(own, 'fails');
    // In the others an error ends it at once.
    if (says && (wants === 'fails' || !/^(?:go|rust)$/.test(syntax)))
      return true;
    const isTried = /\?;?$/.test(own) || /^try\s/.test(right);
    if (isTried && (TAKES_ONE.test(own) || mayFail(own))) return true;
    if (set) {
      const isSame = !TAKES_ONE.test(own) && holdsIt(own);
      if (isSame) for (const x of set.names) same.add(x);
      else learn(set.names, own);
      continue;
    }
    if (says === false) continue;
    // `validate(text)`, `Objects.requireNonNull(text)`, but no `list.add(text)`
    const isCheck =
      /^(?:(?:\$?this|self|static|[A-Z]\w*)\s*(?:\.|::)\s*)*\w+[?!]?(?:\s*\(|\s+[\w$@"':])/.test(
        own
      );
    const isOfNone = kind === 'none' && OF_NONE.test(own);
    const isAsked = OF_BLANK.test(own) || isOfNone;
    const isOther = isList || (kind !== 'none' && OF_NONE.test(own));
    const isAsking = isAsked || (!isOther && mayFail(own));
    if (isCheck && !LOGS.test(own) && isAsking) return true;
  }
  if (at === null) return false;
  // A condition in the statement itself: `text.isEmpty() ? "" : ask(text)`.
  const { at: from, end } = statements[i];
  const start =
    i === fn ? closing(code.text, code.text.indexOf('(', from)) + 1 : from;
  const before = code.text.slice(start, at);
  const c = conditionOf(code, i);
  // `if (text.isEmpty()) return ask("Hello");`
  const test = closing(before, before.indexOf('(')) + 1;
  const isBehind = c && test < before.length;
  if (isBehind && maySay(c.test, !c.isIf)) return true;
  const own = isBehind ? before.slice(test) : before;
  if (HAS_CHOICE.test(own) && isAbout(own)) return true;
  const behind =
    syntax === 'ruby' &&
    /\s(if|unless)\s([\s\S]+)$/.exec(code.text.slice(at, end));
  if (behind && maySay(behind[2], behind[1] !== 'if')) return true;
  // It hands the empty value on to a function that may end with it.
  return (
    !!next &&
    getsNothing({ ...next, code, at }, (value) =>
      holdsIt(value) ? [kind] : null
    )
  );
}

/** Where the name of a function stands: not the `d` of `void d(String x)`. */
function nameAt({ text, statements, heads }: Code, fn: number): number {
  const { at } = statements[fn];
  const { name } = heads.get(fn)!;
  const word = new RegExp(`(?<!\\w)${name.replace('?', '\\?')}(?!\\w)`);
  return at + Math.max(0, text.slice(at, at + MAX_ARGS).search(word));
}
/** What stands in brackets, part for part, as it is written. */
function partsAt({ text, lexed }: Code, from: number, last = text.length) {
  const out: { at: number; value: string }[] = [];
  const end = Math.min(last, from + MAX_ARGS);
  for (let i = from, at = from, depth = 0; i <= end; i++) {
    const isEnd = i === end || (depth === 0 && ')]}'.includes(text[i]));
    if (isEnd || (depth === 0 && text[i] === ',')) {
      out.push({ at, value: lexed.uncommented.slice(at, i).trim() });
      at = i + 1;
    }
    if (isEnd) break;
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i])) depth--;
  }
  return out;
}
/** The arguments of what is asked, as they are written. */
function argumentsAt({ code, at, name }: Omit<Asked, 'stops'>): string[] {
  const { text, lexed, syntax } = code;
  const out: string[] = [];
  const start =
    /^[?!]?(?:\s*<[^<>()]*>)?(?:\s*\.\s*(?:call|invoke|Invoke))?\s*\.?(\()?/.exec(
      text.slice(at + name.length, at + name.length + 300)
    )!;
  const own = code.statements[statementAt(code, at)];
  if (!own || (!start[1] && !/^(?:ruby|elixir)$/.test(syntax))) return out;
  // `"" |> Ask.ask()`
  const piped = /([^|=(\n]*)\|>\s*[\w.]*$/.exec(
    lexed.uncommented.slice(Math.max(0, at - 200), at)
  )?.[1];
  if (piped !== undefined) out.push(piped.trim());
  const parts = partsAt(code, at + name.length + start[0].length, own.end);
  // C#: `null!`
  out.push(...parts.map((p) => p.value.replace(/!+$/, '')));
  return out;
}
const LABEL = /^(\w+)\s*(?::(?!:)|=(?!=))\s*/;
/** What kind of nothing a written value is; null for all else. */
function kindOf(value: string): Kind | null {
  if (NONE.test(value)) return 'none';
  if (BLANK.test(value)) return IS_TEXT.test(value) ? 'text' : 'list';
  // `Request(text: "")`
  const [, list] =
    /^(?:new\s+|&)?[\w.<>]+\s*[({]([\s\S]*)[)}]$/.exec(value) ?? [];
  const kinds = list
    ? split(list).map((part) => kindOf(part.replace(LABEL, '')))
    : [];
  if (kinds.includes(null)) return null;
  return KINDS.slice(1).find((kind) => kinds.includes(kind)) ?? null;
}

/** What was found for a name in a file: a test file asks again and again. */
const once = <T>(find: (code: Code, name: string) => T) => {
  const files = new WeakMap<Code, Map<string, T>>();
  return (code: Code, name: string): T => {
    const known = files.get(code) ?? new Map<string, T>();
    files.set(code, known);
    if (!known.has(name)) known.set(name, find(code, name));
    return known.get(name)!;
  };
};
/** Where a file calls something by its name. */
const callsOf = once((code, name) =>
  [
    ...code.text.matchAll(new RegExp(`(?<!\\w)${name}(?=\\s{0,9}\\()`, 'g')),
  ].map((m) => m.index)
);
/** The values that a file may give to a name, as they are written. */
const valuesOf = once(({ lexed: { uncommented: source } }, name) => {
  const LIST = '[^\\n]{0,20}?(?:\\[\\][\\w.]+)?([\\[({][^\\n]{0,200}[\\])}])';
  const out: string[] = [];
  const all = (pattern: string) => source.matchAll(new RegExp(pattern, 'gm'));
  // `text = ""`, `text := ""`, `val text: String = ""`, `let(:text) { "" }`
  for (const [, a, b] of all(
    `(?<![\\w.])${name}\\s*(?::[^=\\n;(]{1,60})?(?::=|=(?![=>~]))(?!\\s*range\\b)\\s*([^\\n;]{0,300})|\\blet!?\\(:${name}\\)\\s*\\{([^{}\\n]{0,300})\\}`
  ))
    out.push((a ?? b).trim());
  // `for text in ["", " "]`, `["", nil].each do |text|`, `listOf("").forEach { it`
  for (const [, a, b, c] of all(
    `\\bfor\\b[^;\\n]{0,40}?\\b${name}\\)?\\s*(?::=\\s*range|in|:|of|<-)\\s${LIST}|([[(][^\\n]{0,200}[\\])])\\.\\w*[eE]ach\\w*[\\s({]*(?:do\\s*)?\\|?${name === 'it' ? '' : `${name}\\b`}|\\beach\\(([[(][^\\n]{0,200}[\\])]),\\s*fn\\s+${name}\\b`
  )) {
    const list = a ?? b ?? c;
    out.push(...split(list.slice(1, closing(list, 0))));
  }
  return out.slice(0, MAX_VALUES);
});
/** The values of a field in the cases of a file, for `tt.text` and `c[:text]`:
 * `{text: ""}`, or in Go `[]struct{ name, text string }{{"a", ""}}`. */
const cellsOf = once((code, field) => {
  const written = `"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|[^,\\n})\\]]*`;
  const label = new RegExp(
    `(?<![\\w.])["':]?${field}["']?\\s*(?::(?![:=])|=>|=(?![=~>]))\\s*(${written})`,
    'g'
  );
  const out = [...code.lexed.uncommented.matchAll(label)].map((m) => ({
    at: m.index,
    value: m[1].trim(),
  }));
  const tables = code.text.matchAll(/\bstruct\s*\{([^{}]*)\}\s*\{/g);
  for (const m of tables) {
    const names: string[] = m[1].match(/\w+(?=\s*,|[ \t]+\S)/g) ?? [];
    const index = names.indexOf(field);
    if (index < 0) continue;
    for (const { at, value } of partsAt(code, m.index + m[0].length)) {
      // One that is cut off or of another form may be anything.
      if (!/^(?:\{[\s\S]*\})?$/.test(value)) out.push({ at, value: '?' });
      const cell = partsAt(code, code.text.indexOf('{', at) + 1)[index];
      if (value && cell && !LABEL.test(cell.value)) out.push(cell);
    }
  }
  return out;
});
/** What marks a test with the values it is run with. */
const DATA =
  /(?:\b(?:ValueSource|InlineData|TestCase|Values?|arguments:|case))\s*[([][^\n]*/g;
const ANY_SOURCE =
  /@\w*Source\b|\bMemberData\b|\bClassData\b|\bTestCaseSource\b/g;
function givenBy(marks: string): string[] {
  const texts = [...marks.matchAll(DATA)].flatMap(
    ([data]) =>
      data.match(/(["'])(?:(?!\1)[^\\\n]|\\.)*\1|\b(?:null|nil|None)\b/g) ?? [
        '?',
      ]
  );
  for (const [source] of marks.matchAll(ANY_SOURCE))
    if (/Null|Empty/.test(source)) texts.push('""');
    else if (!source.endsWith('ValueSource')) texts.push('?');
  return texts;
}
/** The kinds of values that are all nothing; null when one is not. */
function allOf(values: readonly (Kind | null)[]): Kind[] | null {
  const kinds = values.filter((k) => k !== null);
  return kinds.length > 0 && kinds.length === values.length ? kinds : null;
}
/** What kinds of nothing a test gives for an argument; null when it may give
 * something. */
function kindsIn(
  { code, at }: Pick<Asked, 'code' | 'at'>,
  value: string,
  depth = 0
): readonly Kind[] | null {
  const { statements, heads } = code;
  const own = kindOf(value);
  if (own) return [own];
  const [, name, field] =
    /^[&$@]?(\w+)(?:(?:\.|\[["':])(\w+)["']?\]?)?$/.exec(value) ?? [];
  if (!name || depth > 3) return null;
  const i = statementAt(code, at);
  const outwards = [i, ...around(statements, i)];
  if (field) {
    const cells = cellsOf(code, field);
    if (cells.length > MAX_CELLS) return null;
    // The cases stand in the nearest one that has the field.
    for (const { at: from, end } of outwards.map((n) => statements[n])) {
      const own = cells.filter((c) => c.at >= from && c.at < end);
      if (own.length > 0) return allOf(own.map((c) => kindOf(c.value)));
    }
    return null;
  }
  const fn = outwards.find((n) => heads.has(n)) ?? -1;
  return kindsOfName(code, [fn, name, depth].join(' '));
}
/** Those of a name in a function: many calls ask for the same one. */
const kindsOfName = once((code, key): readonly Kind[] | null => {
  const { statements, heads, lexed, text } = code;
  const [place, name, by] = key.split(' ');
  const [fn, depth] = [Number(place), Number(by)];
  const head = heads.get(fn);
  const index = head?.params.findIndex((p) => p.name === name) ?? -1;
  const values: (Kind | null)[] = [];
  if (head && index >= 0) {
    const header = nameAt(code, fn);
    const from = Math.max(statements[fn].at, header - MAX_ARGS);
    values.push(...givenBy(lexed.uncommented.slice(from, header)).map(kindOf));
    // What the tests give to a helper of theirs.
    const calls = callsOf(code, head.name);
    if (calls.length > MAX_VALUES) return null;
    for (const place of calls) {
      if (place === header) continue;
      const given = argumentsAt({ code, at: place, name: head.name })[index];
      const kinds = kindsIn({ code, at: place }, given ?? '?', depth + 1);
      values.push(...(kinds ?? [null]));
    }
  } else values.push(...valuesOf(code, name).map(kindOf));
  return allOf(values);
});

/** The argument for a parameter, by its name or its place; '' without one. */
function valueOf(
  all: readonly string[],
  q: Pick<Stop, 'index' | 'name' | 'names'>
) {
  const labelOf = (text = '') => LABEL.exec(text)?.[1] ?? '';
  const own = all.find((a) => labelOf(a) === q.name) ?? all[q.index] ?? '';
  const label = labelOf(own);
  const isOther = label !== q.name && q.names.includes(label);
  return isOther ? '' : own.replace(LABEL, '');
}
/** Whether what is asked gets only empty values with which it may end. */
export function getsNothing(
  { stops, code, ...at }: Open<Asked>,
  kindsOf = (value: string) => code && kindsIn({ code, ...at }, value)
): boolean {
  const all = code && stops.length > 0 ? argumentsAt({ code, ...at }) : [];
  return stops.some(({ index, name, names }) => {
    const value = valueOf(all, { index, name, names });
    return kindsOf(value)?.every((kind) =>
      stops.some((s) => s.index === index && s.kind === kind)
    );
  });
}

/** The parameters of the function around `at` that may end it before that. */
export function stopsOf({
  code,
  at,
  next,
  find = () => [],
}: Open<Pick<Asked, 'code' | 'at'>> & {
  next?: Pick<Asked, 'name' | 'stops'>;
  find?: Find;
}): Stop[] {
  if (!code) return [];
  const { statements, heads, named, syntax } = code;
  const i = statementAt(code, at);
  if (i < 0) return [];
  const fn = [i, ...around(statements, i)].find((n) => heads.has(n));
  const head = fn === undefined ? undefined : heads.get(fn);
  if (fn === undefined || !head) return [];
  // Elixir: `def ask(""), do: …` stands before it.
  const others = syntax === 'elixir' ? (named.get(head.name) ?? []) : [];
  const isTaken = (index: number, kind: Kind) =>
    others.some((o) => {
      const args = argumentsAt({
        code,
        at: nameAt(code, o.index),
        name: head.name,
      });
      return o.index < fn && kindOf(args[index] ?? '') === kind;
    });
  const names = head.params.map((p) => p.name);
  return head.params.flatMap((param, index) =>
    KINDS.filter(
      (kind) =>
        isTaken(index, kind) ||
        mayEnd({ code, fn, at, ...param, kind, next, find, depth: 0 })
    ).map((kind) => ({ index, name: param.name, names, kind }))
  );
}
