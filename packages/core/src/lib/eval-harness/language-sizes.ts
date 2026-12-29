/**
 * With which lengths of a text a function surely ends before a place in it, as
 * in `if (text.length() < 10) return text;`. For the languages that are not
 * parsed. What cannot be told ends nothing. Pure.
 */
import {
  argumentFor,
  argumentsIn,
  type Call,
  armsIn,
  armsOf,
  around,
  assignmentIn,
  boundIn,
  callsIn,
  childrenOf,
  choiceIn,
  conditionOf,
  defaultFor,
  joinedIn,
  needsIn,
  numberIn,
  once,
  PLAIN,
  withSigns,
  wordsIn,
} from './language-expressions';
import {
  ALL,
  ALWAYS,
  and,
  both,
  type Box,
  boxOf,
  type Does,
  type Effect,
  either,
  endsWhen,
  FAILS,
  GOES_ON,
  holdsAll,
  inOrder,
  isAtBlanks,
  join,
  madeBy,
  NEVER,
  not,
  NOTHING,
  or,
  pick,
  type Range,
  saysOf,
  surely,
  type Truth,
  UNKNOWN,
  type What,
} from './language-lengths';
import { statementAt } from './language-shown';
import {
  type Code,
  closing,
  type Fn,
  split,
  type Syntax,
} from './language-statements';
import { LEAVES } from './language-ways';

/** No person writes more: signs of a function before the call, calls in a
 * statement or clauses of a function, brackets in brackets, functions that hand
 * a text on to each other. */
const MAX_SIZE = 20_000;
const MAX_FOUND = 50;
const MAX_DEPTH = 20;
const MAX_CALLS = 5;

interface Held {
  what?: What;
  /** Or a written number, */
  number?: number;
  /** what a condition said of the text, */
  truth?: Truth;
  /** or in Go and Rust the texts for which it is an error. */
  fails?: readonly Box[];
  /** The texts for which it is still that: `text = text[:4000]`. */
  on: readonly Box[];
}
const PIPE = '\u25b8';
const NONE = /^(?:null|nil|None)$/;
/** A name for what comes there: `let n`, and in Rust and Elixir `n`. */
const BINDS = /^(?:let|var|val|final|int|Integer|String) (?!nil$)([a-z_]\w*)$/;
const TAKES_ALL = /^(?:_|else|default)$/;
/** Other ways to say `n in 0..9`. */
const SAY_IN: readonly [RegExp, string][] = [
  // Swift, Rust: `if case 0..<10 = text.count`
  [/^(?:case|let) (.+?) = (.+)$/, '$2 in $1'],
  [/^(.+?) ~= (.+)$/, '$2 in $1'],
  [/^matches!\((.+?), (.+)\)$/, '$1 in $2'],
  // `(0..9).cover?(text.size)`
  [
    /^\(?([^().]*\.\.[^()]*)\)?\.(?:cover\?|include\?|contains)\((.+)\)$/,
    '$2 in $1',
  ],
];
const IS_AS = /^(\S.*?) (!in|not in|in|is not|is|case) (.+)$/;
const SIGN = /[<>=!]+/;
/** The signs of a comparison, and how each reads from the other side:
 * `10 > text.length()`. */
const TURNED: Readonly<Record<string, string | undefined>> = {
  '<': '>',
  '<=': '>=',
  '>': '<',
  '>=': '<=',
  '==': '==',
  '===': '===',
  '!=': '!=',
  '!==': '!==',
};
/** C#: `{ Length: < 10 }`, Dart: `String(length: < 10)` */
const HAS_MEMBER = /^(?:String ?\(|\{) ?(\w+): (.+?) ?[)}]$/;

/* ---------- ways to end ---------- */

const THROWS =
  /(?<![.\w])(?:throw|raise|panic!?|abort|bail!|fatalError|error(?=\()|fail)(?![\w.:=])/;
const LOGS =
  /^(?:[\w$]+\s?\.\s?)*(?:\w*[lL]og\w*|\w*[pP]rint\w*|puts|pp?|echo|warn\w*|dump|debug\w*|info)!?\b/;
/** Where a statement leaves the function, or a round of a loop. */
const wayOut = (text: string) =>
  LEAVES.exec(text) ?? (LOGS.test(text) ? null : THROWS.exec(text));
/** There a function gives its error back, and it ends the one that called it
 * only in these ways. */
const HAS_ERRORS = /^(?:go|rust|elixir)$/;
const ENDS_IT: Partial<Record<Syntax, RegExp>> = {
  rust: /\?$|\.(?:unwrap|expect)\(/,
  elixir: /^\{?:ok\b.*=|!\(/,
};
const IS_ERROR =
  /\berrors\.New\(|\bErr[A-Z]|Error(?:f\(|\{)|(?<!\.)\bErr\s?\(|:error\b/;
/** They fail when the first thing that they get does not hold, or when it does. */
const WANTS =
  /^(?:require|checkArgument|isTrue|assert!|abort_unless|throw_unless)$/;
const REFUSES = /^(?:abort_if|throw_if)$/;
/** C#: `ArgumentOutOfRangeException.ThrowIfLessThan(text.Length, 10)` */
const THROWS_IF = /^ThrowIf(Less|Greater)Than(OrEqual)?$/;
/** Methods that change the text itself: `text.append(more)`. */
const CHANGES =
  /^[$@]?(\w+)\s?\.\s?(?:append|push\w*|concat|prepend|insert|replace\w*|clear|truncate|remove\w*|\w+!)/;
const OF_LOOP = /^(?:break|continue|next|goto)\b/;
const IS_ELSE = /^(?:else|else?if)\b/;
/** `else if (…) {`, `let a = if … {`, `return if (…) {` */
const LATER =
  /^(?:else?(?=if)|else\s|return\s|[^=(){}<>!]*=\s)\s*(if|unless)\b/;
/** `break` leaves a choice there, and not the function. */
const HAS_BREAK = /^(?:go|java|csharp|php|swift|dart)$/;
/** Kotlin: `val own = text.takeIf { it.length > 9 } ?: return ""` */
const TAKES = /(\w+)\.take(If|Unless) ?\{\} ?\?: ?((?:return|throw)\b.*)$/;

/** The functions of a name in all of the product. */
export type Find = (name: string) => readonly { code: Code; fn: Fn }[];
/** The number that a name in a file stands for. */
export type NumberOf = (code: Code, name: string) => number | undefined;
interface Asked {
  code: Code;
  fn: Fn;
  /** The parameter that gets the text. */
  name: string;
  find: Find;
  numberOf: NumberOf;
  /** The numbers that others get. */
  numbers?: ReadonlyMap<string, number>;
}
const answers = new WeakMap<Fn, Map<string, Does>>();
/** A branch of a condition or a choice. It gets only the texts that came into
 * none of those before it. */
interface Arm {
  t: Truth;
  /** Its statement, and what it does on the same line. */
  at: number;
  own: string;
  /** What it calls the value: `n -> …`. */
  name?: string;
  held?: Held | null;
}

/** Statements that run one after the other. */
interface Block {
  from: number;
  to: number;
  /** What stands last there is given back. */
  isLast: boolean;
  depth: number;
}

/* ---------- what a file says, the same for each parameter ---------- */

/** One sign for a pipe that is no `>`, and no marks of a value that may be
 * missing. */
const plainIn = once(({ syntax }, source) =>
  withSigns(source, syntax)
    .replace(/::<[^()]{0,80}>(?=\()/g, '')
    .replace(/[?!&]{1,3}\./g, '.')
    .replace(/\|>/g, PIPE)
);
/** Whether a statement splits texts only at blanks. */
const isWordsAt = once(({ statements, lexed }, key) => {
  const n = Number(key);
  const { at, end, last } = statements[n];
  const to = last > n ? statements[n + 1].at : end;
  return isAtBlanks(lexed.uncommented.slice(at, to));
});
/** C#: `text is not { Length: >= 10 }`. What stands in such brackets is a
 * statement of its own. */
const withMembers = (q: { code: Code; text: string; at: number }) => {
  const { statements, syntax } = q.code;
  let next = q.at + 1;
  return q.text.replace(/\{\}/g, (all) => {
    const own = statements[next]?.text ?? '';
    if (syntax !== 'csharp' || !/^\w+: /.test(own)) return all;
    next++;
    return `{ ${own} }`;
  });
};
/** The condition of a statement, also of `else if (…) {`, and what it does on
 * the same line. */
const conditionAt = once((code, key) => {
  const n = Number(key);
  const { text, last } = code.statements[n];
  const [all = '', word = ''] = LATER.exec(text) ?? [];
  const c = conditionOf(code, n, text.slice(all.length - word.length));
  if (!c) return null;
  const next = code.statements[n + 1]?.text;
  const isBelow = last > n && c.branch[0] === next;
  return {
    ...c,
    test: withMembers({ code, text: c.test, at: n }),
    own: isBelow ? '' : (c.branch[0] ?? ''),
  };
});

/** Reads a function with one text from its start on. */
function readerOf({
  code,
  fn,
  name: param,
  find,
  numberOf,
  numbers = new Map(),
  what = 'text',
  calls = 0,
}: Asked & { what?: What; calls?: number }) {
  const { statements, syntax } = code;
  const params = new Set(fn.params.map((p) => p.name));
  const names = new Map<string, Held>([
    ...[...numbers].map(([x, number]) => [x, { number, on: [ALL] }] as const),
    [param, { what, on: [ALL] }],
  ]);
  /** The statement that is read splits texts only at blanks. */
  let isInWords = true;
  const lookAt = (n: number) => void (isInWords = isWordsAt(code, `${n}`));
  const isMentioned = (text: string) =>
    wordsIn(text).some((word) => names.has(word));

  const plain = (source: string) => plainIn(code, source);

  /** The parameters with a known number that were asked for it. */
  const used = new Set<string>();
  const numberFor = (name: string) => {
    const number = names.get(name)?.number;
    if (number !== undefined) used.add(name);
    return number;
  };
  const limitIn = (text: string): number =>
    params.has(text)
      ? (numberFor(text) ?? NaN)
      : numberIn(
          text.replace(/\s(?=\.)|\sas\s\w+$/g, ''),
          (name) =>
            numberFor(name) ??
            (params.has(name) ? undefined : numberOf(code, name))
        );
  const callOf = (text: string) =>
    callsIn(text).find((c) => c.from === 0 && c.close === text.length - 1);
  /** What a method, a member or a function is asked for: `text` and `trim`. */
  const usedIn = (text: string, depth: number) => {
    const { path = '', name = '', args = '' } = callOf(text) ?? {};
    const [, of = '', member] = /^(.+)\.\s?(\w+)[?!]?$/.exec(text) ?? [];
    const own = path.slice(0, -name.length).replace(/(?:\.|::)$/, '');
    const held = heldBy(path ? own : of, depth + 1);
    if (held?.what || !path) return { held, name: member ?? name, args };
    const [first = null] = argumentsIn(args)
      .slice(0, 2)
      .flatMap(({ value }) => heldBy(value, depth + 1) ?? []);
    return { held: first, name, args: '' };
  };
  const after = (held: Held | null, name: string): Held | null => {
    const what = madeBy(held?.what, name);
    const isKnown = what && (what !== 'list' || isInWords);
    return isKnown ? { what, on: held!.on } : null;
  };
  /** What an expression has of the text; null when that cannot be told. */
  const heldBy = (source: string, depth = 0): Held | null => {
    if (params.has(source)) return names.get(source) ?? null;
    const text = source
      .trim()
      .replace(
        /^(?:[&*$@\\]|\[\]|\([sS]tring\)\s?|(?:return|await|try|mut)\s)+/,
        ''
      )
      .replace(/(?:[!?]{1,3}|\sas\s\w+)$/, '')
      // Kotlin: `text.ifEmpty { return "" }`
      .replace(/ ?\{\}$/, '()');
    if (text === '' || depth > MAX_DEPTH) return null;
    const go = (part: string) => heldBy(part, depth + 1);
    if (/^[\p{L}_]\w*$/u.test(text)) return names.get(text) ?? null;
    if (text[0] === '(' && closing(text, 0) === text.length - 1)
      return go(text.slice(1, -1));
    // `text |> String.trim()`
    const steps = split(text, PIPE);
    if (steps.length > 1)
      return go(
        steps.reduce((all, step) =>
          step.replace(/\((\))?/, (_, end) => `(${all}${end ?? ', '}`)
        )
      );
    // `text ?: ""`, `text ?? ""`
    for (const sign of ['??', '?:', '||']) {
      const [first, ...others] = split(text, sign);
      if (others.length > 0) return go(first);
    }
    // `text == null ? "" : text.strip()`
    const [test, ...rest] = split(text, ' ? ');
    if (rest.length > 0) {
      const [a, b = ''] = split(rest.join(' ? '), ' : ');
      const [t, x, y] = [truthOf(test, depth + 1), go(a), go(b)];
      if (y) return { ...y, on: both(y.on, t.no) };
      return x && { ...x, on: both(x.on, t.yes) };
    }
    const { held, name, args } = usedIn(text, depth);
    // `text.count('a')`, but `text.codePointCount(0, 9)`
    const isOfPart = args && /^(?:count|size|length|len)$/.test(name);
    return isOfPart ? null : after(held, name);
  };

  /** Whether a length is one from … to …. */
  const between = ({ what, on }: Held, from: number, to: number): Truth => {
    if (Number.isNaN(from + to)) return UNKNOWN;
    const box: Box =
      what === 'words' ? [0, Infinity, from, to] : [from, to, 0, Infinity];
    const { yes, no } = surely(from > to ? [] : [box]);
    return { yes: both(yes, on), no: both(no, on) };
  };
  /** The name that a pattern gives to all that comes there. */
  const nameIn = (pattern: string) =>
    BINDS.exec(
      /^(?:rust|elixir)$/.test(syntax) ? `let ${pattern}` : pattern
    )?.[1];
  /** Whether a value is as a pattern or a comparison says: `< 10`, `0..9`,
   * `4 | 5`, `n if n < 10`, `""`. */
  const fits = (held: Held | null, source: string, depth = 0): Truth => {
    const text = source.trim();
    if (!held?.what || depth > MAX_DEPTH) return UNKNOWN;
    const go = (part: string) => fits(held, part, depth + 1);
    const [, head, when] = /^(.+?) (?:if|when|where) (.+)$/.exec(text) ?? [];
    if (when) {
      const name = nameIn(head) ?? '_';
      const before = names.get(name);
      names.set(name, held);
      const t = and([go(head), truthOf(when, depth + 1)]);
      names.delete(name);
      if (before) names.set(name, before);
      return t;
    }
    for (const sign of [',', '||', '|', ' or ', '&&', ' and ']) {
      const parts = split(text, sign);
      if (parts.length > 1)
        return (/&|and/.test(sign) ? and : or)(parts.map(go));
    }
    if (/^(?:not |!)/.test(text))
      return not(go(text.replace(/^(?:not |!)/, '')));
    if (nameIn(text)) return ALWAYS;
    const own = text.replace(/^(?:in |={1,3} ?)/, '');
    if (own[0] === '(' && closing(own, 0) === own.length - 1)
      return go(`in ${own.slice(1, -1)}`);
    const [, member, by] = HAS_MEMBER.exec(own) ?? [];
    if (member) return fits(after(held, member), by, depth + 1);
    if (held.what === 'text') {
      if (/^(?:is )?String$/.test(own)) return ALWAYS;
      if (NONE.test(own) || (syntax === 'elixir' && /^[%[{:\d]/.test(own)))
        return NEVER;
      // What stands in it is not known here, only that it is not longer.
      const most = /^(["'])\s*\1$/.test(own) ? own.length - 2 : NaN;
      const t = between(held, 0, most);
      return most > 0 ? { yes: [], no: t.no } : t;
    }
    if (held.what === 'list') return UNKNOWN;
    const [, sign, limit] = /^([<>]=?) ?(.+)$/.exec(own) ?? [];
    if (sign) {
      const n = limitIn(limit) - (/^(?:<|>=)$/.test(sign) ? 1 : 0);
      const t = between(held, 0, n);
      return sign[0] === '<' ? t : not(t);
    }
    const [, from, to, last] =
      /^([^\s.]*) ?(\.\.[.<=]?|until) ?([^\s.]*)$/.exec(own) ?? [];
    if (!to) return between(held, limitIn(own), limitIn(own));
    const isOpen =
      /<|until/.test(to) ||
      to === { rust: '..', ruby: '...' }[syntax as string];
    const end = last === '' ? Infinity : limitIn(last) - (isOpen ? 1 : 0);
    return between(held, from === '' ? 0 : limitIn(from), end);
  };

  /** Ruby, Elixir: `check text` */
  const inBrackets = (text: string) =>
    /^(?:ruby|elixir)$/.test(syntax)
      ? text.replace(/^((?:\w+\.)*\w+[?!]?) (?=[\w@:])(.*)$/, '$1($2)')
      : text;
  /** What a function of the repository does with the text that it gets. */
  const doneBy = ({ name, args: source }: Call): Does | null => {
    if (calls >= MAX_CALLS || !isMentioned(source)) return null;
    const args = argumentsIn(source);
    const given = args.map(({ value }) => heldBy(value));
    const at = given.findIndex((held) => held?.what);
    const own = code.named.get(name)?.map((fn) => ({ code, fn }));
    const all = own ?? find(name);
    // Two of a name are clauses in a module of Elixir; else nobody knows which.
    const homes = new Set(
      all.map(({ code: { statements }, fn }) =>
        syntax === 'elixir' ? statements[statements[fn.index].parent] : fn
      )
    );
    if (at < 0 || homes.size !== 1) return null;
    const { what, on } = given[at]!;
    const limits = args.map(({ value }) => limitIn(value));
    const known = answers.get(all[0].fn) ?? new Map<string, Does>();
    answers.set(all[0].fn, known);
    const labels = args.map(({ label }) => label);
    const key = [what, at, ...labels, ...limits].join(' ');
    // One that calls itself comes back here.
    if (!known.has(key)) {
      known.set(key, NOTHING);
      const does = all.slice(0, MAX_FOUND).flatMap(({ code, fn }) => {
        const names = fn.params.map((p) => p.name);
        // Elixir: `def check("", least \\ 10)`
        const [head] =
          syntax === 'elixir' ? callsIn(code.statements[fn.index].text) : [];
        const patterns = head ? split(head.args) : names;
        const least = patterns.filter((p) => !p.includes('\\')).length;
        const isOther = args.length < least || args.length > patterns.length;
        const index = names.indexOf(labels[at]);
        const place = index < 0 ? at : index;
        if (place >= patterns.length || (head && isOther)) return [];
        const name = patterns[place].replace(/ ?\\.*$/, '');
        const numbers = new Map(
          names.flatMap((name, index): [string, number][] => {
            if (index === place) return [];
            const arg = argumentFor(args, { index, name, names });
            const other = defaultFor({ code, fn, name });
            const n = arg
              ? limitIn(arg)
              : numberIn(other, (x) => numberOf(code, x));
            return Number.isNaN(n) ? [] : [[name, n]];
          })
        );
        const q = { code, fn, name, find, numberOf, numbers, what };
        const reader = readerOf({ ...q, calls: calls + 1 });
        return [{ t: reader.guard(), does: reader.read() }];
      });
      known.set(
        key,
        does.reduceRight((rest, { t, does }) => pick(t, does, rest), NOTHING)
      );
    }
    return pick({ yes: on, no: [] }, known.get(key)!, NOTHING);
  };
  /** The texts for which a function that is called in a text fails. */
  const failing = (text: string) =>
    join(
      callsIn(inBrackets(text.trim()))
        .slice(0, MAX_FOUND)
        .map((call) => doneBy(call)?.fails ?? [])
    );

  const truthOf = (source: string, depth = 0): Truth => {
    const text = source.trim();
    if (text === '' || depth > MAX_DEPTH) return UNKNOWN;
    const go = (part: string) => truthOf(part, depth + 1);
    const joined = joinedIn(text, syntax);
    if (joined) {
      const parts = joined.parts.map(go);
      if (joined.sign === '!') return not(parts[0]);
      return (joined.sign === '||' ? or : and)(parts);
    }
    if (/^(?:true|false)$/.test(text)) return text === 'true' ? ALWAYS : NEVER;
    // Rust: `if let Err(e) = check(text)`
    const [, asked, tried = asked] =
      /^let Err\([^()]*\) = (.*)$|^(.*)\.is_err\(\)$/.exec(text) ?? [];
    if (tried) return { yes: failing(tried), no: [] };
    // Swift: `if let text = text`
    const [, bound, own = bound] =
      /^(?:let|var) (\w+)(?: = (.+))?$/.exec(text) ?? [];
    const it = bound ? heldBy(own) : null;
    if (it) names.set(bound, it);
    if (it) return ALWAYS;
    const [, value = '', how, pattern] =
      IS_AS.exec(
        SAY_IN.reduce((all, [form, to]) => all.replace(form, to), text)
      ) ?? [];
    if (how) {
      const t = fits(heldBy(value), `in ${pattern}`);
      return /!|not/.test(how) ? not(t) : t;
    }
    const [sign = ''] = SIGN.exec(text) ?? [];
    const [left, right, ...more] = text.split(SIGN);
    const turned = more.length === 0 && TURNED[sign];
    if (turned) {
      const a = heldBy(left);
      const t = { yes: a?.fails ?? [], no: [] };
      if (a?.fails && NONE.test(right.trim()))
        return sign[0] === '!' ? t : not(t);
      return a?.what
        ? fits(a, sign + right)
        : fits(heldBy(right), turned + left);
    }
    // `isShort`, `text`
    const held = heldBy(text);
    if (held?.truth)
      return {
        yes: both(held.truth.yes, held.on),
        no: both(held.truth.no, held.on),
      };
    if (held?.what === 'text') return ALWAYS;
    const whole = inBrackets(text);
    const call = callOf(whole);
    const does = call && doneBy(call);
    if (does) return does;
    const { held: of, name, args } = usedIn(whole, depth);
    if (name === 'between?' && of) {
      const [from, to] = split(args).map(limitIn);
      return between(of, from, to);
    }
    const says = of?.what === 'text' && saysOf(name);
    return says ? says(between(of!, 0, 0)) : UNKNOWN;
  };
  /** When the code comes to the end of a text, or to the call in it. */
  const comesTo = (before: string, after?: string) =>
    and(
      needsIn({ before, after, syntax }).map(({ isIf, test }) => {
        const t = truthOf(plain(test));
        return isIf ? t : not(t);
      })
    );

  /** The names with something of the text that a statement sets. */
  const setIn = (text: string) =>
    isMentioned(text)
      ? [
          ...(assignmentIn(text)?.names ?? []),
          ...boundIn(text, syntax),
          CHANGES.exec(text)?.[1] ?? '',
        ].filter((name) => names.has(name))
      : [];
  /** Statements that may run, or not, may set them. */
  const forget = (texts: readonly string[]) =>
    texts.flatMap(setIn).forEach((name) => names.delete(name));
  /** What a branch sets is so only for the texts that come into it. */
  const keep = (before: ReadonlyMap<string, Held>, { no }: Truth) => {
    for (const name of new Set([...before.keys(), ...names.keys()])) {
      const held = before.get(name);
      if (held === names.get(name)) continue;
      if (held?.what ?? held?.truth)
        names.set(name, { ...held!, on: both(held!.on, no) });
      else names.delete(name);
    }
  };
  /** `break` in a `do { … } while (…)` leaves only that. */
  const isPlain = (text: string) =>
    (PLAIN.test(text) && (syntax === 'swift' || !/^do\b/.test(text))) ||
    /^(?:synchronized|lock|unsafe)\b/.test(text);
  const textsIn = (from: number, to: number) =>
    statements.slice(from, to + 1).map((s) => s.text);

  /** Which texts a function or a clause takes: `when byte_size(text) < 10`. */
  const guard = (): Truth => {
    if (syntax !== 'elixir') return ALWAYS;
    const { text } = statements[fn.index];
    const [, own] = /\)\s*when\b([\s\S]*?)(?:,?\s\bdo\b|$)/.exec(text) ?? [];
    lookAt(fn.index);
    const t = fits({ what: 'text', on: [ALL] }, param);
    return own ? and([t, truthOf(plain(own))]) : t;
  };

  /** What it gives back where it says `return` or `throw`, or at its end. */
  const givenBy = (source: string): Does => {
    const text = plain(source).replace(/^\s?(?:return\b)?\s?|;$/g, '');
    if (THROWS.exec(text)?.index === 0) return FAILS;
    if (!HAS_ERRORS.test(syntax)) return { ...truthOf(text), fails: [] };
    if (IS_ERROR.test(text)) return FAILS;
    // Go: `return false, err`
    const all = split(text);
    const { fails } = names.get(all.at(-1)!) ?? {};
    return { ...truthOf(all[0]), fails: fails ?? failing(text) };
  };

  /** Whether what a choice asks for is as an arm wants it. */
  const isAs = (subject: string, pattern: string): Truth => {
    if (TAKES_ALL.test(pattern)) return ALWAYS;
    if (subject === '') return truthOf(pattern);
    const held = heldBy(subject);
    if (held?.what) return fits(held, pattern);
    if (/^(?:true|false)$/.test(pattern))
      return pattern === 'true' ? truthOf(subject) : not(truthOf(subject));
    // `match check(text) { Err(e) => …`, `{:error, reason} -> …`
    const t = { yes: failing(subject), no: [] };
    if (/^(?:Err\b|\{?:error\b)/.test(pattern)) return t;
    return /^(?:Ok\b|\{?:ok\b)/.test(pattern) ? not(t) : UNKNOWN;
  };

  /** What it does with the text: before `at`, a call that gets `args`, where
   * every end counts as one that fails, or in all of it. */
  const read = (at: number | null = null, args = ''): Does => {
    const { at: top, last } = statements[fn.index];
    const isWhole = at === null;
    const i = isWhole ? last + 1 : statementAt(code, at);
    if ((at ?? statements[last].end) - top > MAX_SIZE) return NOTHING;
    const outer = new Set(isWhole ? [] : [i, ...around(statements, i)]);
    /** The statement that is read. */
    let now = fn.index;

    /** `try { check(text) } catch (e) { log(e) }`: it goes on. */
    const failsWhen = (t: Truth): Effect => {
      if (!isWhole && t.yes.length === 0) return GOES_ON;
      const arms = armsOf(code, now, fn.index).filter((n) => n < i);
      const isEnd = arms.every((n) => {
        const ways = textsIn(n + 1, statements[n].last).flatMap(
          (x) => wayOut(x)?.[0] ?? []
        );
        return isWhole
          ? ways.some((way) => THROWS.test(way))
          : ways.length > 0 && !outer.has(n);
      });
      if (isEnd) return endsWhen(t, FAILS);
      return isWhole ? endsWhen(t, NOTHING) : GOES_ON;
    };
    /** What is read stands in a choice or a loop that is not around the call. */
    let inner: 'choice' | 'loop' | null = null;
    /** The names as they were before the branch. */
    let known = new Map(names);
    /** `break` in such a one, or `text = read(); continue;` */
    const staysIn = (way: string) =>
      inner === 'loop' ||
      (inner === 'choice' && /^break/.test(way)) ||
      (/^(?:continue|next)/.test(way) &&
        [...known].some(([name, held]) => names.get(name) !== held));
    /** What a line does. */
    const line = (source: string, isLast = false): Effect => {
      const text = plain(source).trim();
      // Elixir: `with :ok <- check(text), do: ask(text)`
      const [, clauses] = /^with\s(.*?),? do\b/.exec(text) ?? [];
      if (clauses && syntax === 'elixir')
        return inOrder(
          split(clauses).flatMap((clause) => {
            const [pattern, value = ''] = split(clause, '<-');
            const t = value ? isAs(value, pattern) : ALWAYS;
            return [failsWhen(not(t)), line(clause)];
          })
        );
      const checks = callsIn(text)
        .slice(0, MAX_FOUND)
        .flatMap(({ name, args }) => {
          const [first, second = ''] = split(args);
          const [, by, same = ''] = THROWS_IF.exec(name) ?? [];
          const sign = `${by === 'Less' ? '<' : '>'}${same && '='}`;
          if (by) return fits(heldBy(first), sign + second);
          if (WANTS.test(name)) return not(truthOf(first));
          return REFUSES.test(name) ? truthOf(first) : [];
        });
      const value = assignmentIn(text);
      const right = (value?.right ?? text).trim().replace(/;$/, '');
      const fails = /^try\?/.test(right) ? [] : failing(right);
      const isEnd = !HAS_ERRORS.test(syntax) || ENDS_IT[syntax]?.test(text);
      if (isEnd && fails.length > 0) checks.push(surely(fails));
      const did = checks.map(failsWhen);

      const way = wayOut(text);
      const before = text.slice(0, way?.index);
      // `(x) => throw`, `|x| return`
      const isLater = /[=-]>\s?$|(?<!\|)\|\s?$/.test(before);
      const comes = way ? comesTo(before, text.slice(way.index)) : ALWAYS;
      const t = isLater ? UNKNOWN : comes;
      const isRound = !!way && OF_LOOP.test(way[0]);
      if (way && THROWS.test(way[0])) did.push(failsWhen(t));
      else if (isRound && !isWhole && !staysIn(way[0]))
        did.push(endsWhen(t, FAILS));
      else if (!isRound && (way || isLast)) {
        const own = text.slice(way?.index ?? 0);
        did.push(endsWhen(t, isWhole ? givenBy(own) : FAILS));
      }

      const held = heldBy(right);
      const truth = value && !held ? truthOf(right) : UNKNOWN;
      forget([text]);
      const [name, error = name] = value?.names ?? [];
      if (!name || value?.adds) return inOrder(did);
      const on = [ALL];
      names.set(name, (error === name && held) || { truth, on });
      // Go: `isLong, err := check(text)`
      const own = error === name && names.get(name);
      if (!isEnd) names.set(error, { on, ...own, fails });
      return inOrder(did);
    };

    /** The branches of a statement in their order, with those that stand behind
     * it, and the last statement of them. */
    const armsAt = (n: number) => {
      const { text, last } = statements[n];
      const arms: Arm[] = [];
      const did: Effect[] = [];
      let end = last;
      const behind = (form: RegExp) => {
        const out: number[] = [];
        while (form.test(statements[end + 1]?.text ?? '')) {
          out.push(end + 1);
          end = statements[end + 1].last;
        }
        return out;
      };
      const c = conditionAt(code, `${n}`);
      const of = c ? null : choiceIn(text, syntax);
      const [, name = '', how, way] = TAKES.exec(plain(text)) ?? [];
      const it = outer.has(n) ? null : names.get(name);
      if (c) {
        if (c.first) did.push(line(c.first));
        const add = (at: number, c: ReturnType<typeof conditionAt>) => {
          const asked = c ? truthOf(plain(c.test)) : ALWAYS;
          const rest = statements[at].text.replace(/^else\b[\s:]*|\{\}$/g, '');
          // Elixir: `if …, do: {:error, :short}, else: :ok`
          const [own, other] = (c?.own ?? rest).split(/,? else: /);
          arms.push({ at, own, t: c?.isIf === false ? not(asked) : asked });
          if (other) arms.push({ at, own: other, t: ALWAYS });
        };
        add(n, c);
        for (const at of behind(IS_ELSE)) add(at, conditionAt(code, `${at}`));
      } else if (of !== null) {
        // `switch n := len(text); {`, `when (val n = text.length) {`
        const all = split(plain(of).replace(/^\((.*)\)$/, '$1'), ';');
        const subject = assignmentIn(all.at(-1)!)?.right.trim() ?? all.at(-1)!;
        did.push(...all.map((x) => line(x)));
        const held = heldBy(subject);
        let before: Truth[] = [];
        for (const at of last > n
          ? childrenOf(statements, n)
          : behind(/^(?:when|in|else)\b/))
          for (const { pattern, own } of armsIn(
            withMembers({ code, text: statements[at].text, at })
          )) {
            const name = nameIn(plain(pattern).split(/ (?:if|when|where) /)[0]);
            const t = or([...before, isAs(subject, plain(pattern))]);
            // `case 0:` before `case 1:`
            const isEmpty = /:$/.test(statements[at].text) && syntax !== 'go';
            before = isEmpty && statements[at].last === at ? [t] : [];
            if (before.length === 0)
              arms.push({ at, own: own.replace(/^\{\}$/, ''), t, name, held });
          }
      }
      if (it) {
        names.set('it', it);
        const asked = truthOf(plain(statements[n + 1].text));
        names.delete('it');
        arms.push({ at: n, own: way, t: how === 'If' ? not(asked) : asked });
      }
      return { did, arms, end, isChoice: of !== null };
    };

    /** What a branch does, that gets some of the texts. */
    const branch = (arm: Arm, t: Truth, block: Omit<Block, 'from' | 'to'>) => {
      const outside = known;
      known = new Map(names);
      if (arm.name && arm.held) names.set(arm.name, arm.held);
      const did = arm.own ? [line(arm.own, block.isLast)] : [];
      const { at } = arm;
      did.push(walk({ ...block, from: at + 1, to: statements[at].last }));
      keep(known, t);
      known = outside;
      return inOrder(did);
    };
    /** Goes on in the branch of the call: the others end it. */
    const enterMine = (arms: readonly Arm[], isChoice: boolean) => {
      const first = arms.findIndex((arm) => outer.has(arm.at));
      const { at: own } = arms[first];
      // In C# and Dart all arms stand in one statement.
      const parts = isChoice
        ? armsIn(code.text.slice(statements[own].at, at!))
        : [];
      const mine = arms.findLastIndex(
        (arm, n) => arm.at === own && n < first + Math.max(1, parts.length)
      );
      const { t, name, held } = arms[mine];
      const others = arms.slice(0, mine).map((arm) => not(arm.t));
      // The call may stand in the condition itself.
      const isAsked = !isChoice && own === i;
      const comes = and(isAsked ? others : [...others, t]);
      if (name && held) names.set(name, held);
      if (isChoice && own === i) before = `${parts.at(-1)?.own ?? ''} `;
      return { own, did: endsWhen(not(comes), FAILS) };
    };
    /** What statements do, up to the call. */
    const walk = ({ from, to, isLast, depth }: Block): Effect => {
      if (depth > MAX_DEPTH) {
        forget(textsIn(from, to));
        return endsWhen(UNKNOWN, NOTHING);
      }
      const all: Effect[] = [];
      for (let n = from, end = to; n <= end && n < i;) {
        const { text, last } = statements[n];
        now = n;
        lookAt(n);
        const isLoop = /^while\b/.test(text);
        // It may be changed before the condition is asked again.
        if (isLoop && !outer.has(n)) forget(textsIn(n + 1, last));
        const { did, arms, end: past, isChoice } = armsAt(n);
        all.push(...did);
        if (arms.some((arm) => outer.has(arm.at))) {
          const { own, did } = enterMine(arms, isChoice);
          all.push(did);
          n = own + 1;
          end = statements[own].last;
          continue;
        }
        if (outer.has(n)) {
          if (n !== fn.index) all.push(line(text));
          end = last;
          n++;
          continue;
        }
        const block = { isLast: isLast && past >= to, depth: depth + 1 };
        const outside = inner;
        if (isLoop) inner = 'loop';
        else if (isChoice && HAS_BREAK.test(syntax)) inner ??= 'choice';
        let rest = ALWAYS;
        const branches = arms.map((arm) => {
          const did = branch(arm, and([rest, arm.t]), block);
          rest = and([rest, not(arm.t)]);
          return { t: arm.t, did };
        });
        inner = outside;
        all.push(
          branches.reduceRight(
            (rest, { t, did }) => either(t, did, rest),
            GOES_ON
          )
        );
        if (arms.length > 0) forget([text]);
        else all.push(line(text, block.isLast));
        if (arms.length === 0 && last > n) {
          if (!isPlain(text)) forget(textsIn(n + 1, last));
          const did = walk({ ...block, from: n + 1, to: last });
          all.push(isPlain(text) ? did : either(UNKNOWN, did, GOES_ON));
        }
        n = past + 1;
      }
      return inOrder(all);
    };

    const head = code.text.slice(top, statements[fn.index].end);
    const params = closing(head, head.indexOf('(')) + 1;
    // `fun isShort(text: String) = text.length < 10`
    const [, own] =
      /(?:=>|\bdo:|=(?![=>]))([\s\S]+)$/.exec(head.slice(params)) ?? [];
    const isChosen = choiceIn(statements[fn.index].text, syntax) !== null;
    /** What stands before the call in its statement. */
    let before = code.text.slice(
      i === fn.index ? top + params : statements[i]?.at,
      at ?? 0
    );
    const from = fn.index + (isChosen ? 0 : 1);
    const all = isWhole ? [] : [endsWhen(not(guard()), FAILS)];
    if (isWhole && last === fn.index && own) all.push(line(own, true));
    all.push(walk({ from, to: last, isLast: isWhole, depth: 0 }));
    if (!isWhole) {
      now = i;
      lookAt(i);
      const { text, end } = statements[i];
      if (/^with\b/.test(text)) all.push(line(text));
      // `ask(checked(text))`
      const failed = HAS_ERRORS.test(syntax) ? [] : failing(plain(args));
      const comes = comesTo(before, code.text.slice(at, end));
      all.push(failsWhen(surely(failed)), endsWhen(not(comes), FAILS));
    }
    return inOrder(all).ends;
  };
  return { read, guard, used, heldBy: (text: string) => heldBy(plain(text)) };
}

/** The texts with which a function surely ends before `at`. `without` names the
 * parameters that a call must not give for it. */
export function rangesOf({
  at,
  args,
  given,
  ...q
}: Asked & {
  at: number;
  /** What the call there gets. */
  args: readonly string[];
  /** What it hands on there, each with texts that end what gets it. */
  given: readonly { value: string; range: Range }[];
}): { kind: Range; without?: string[] }[] {
  const { code, fn } = q;
  const endsWith = (numbers?: ReadonlyMap<string, number>) => {
    const reader = readerOf({ ...q, numbers });
    const all = [reader.read(at, args.join()).fails];
    for (const { value, range } of given) {
      const held = reader.heldBy(value);
      if (held?.what === 'text') all.push(both([boxOf(range)], held.on));
    }
    // `def ask(text) when byte_size(text) < 10, do: …` stands before it.
    const { parent } = code.statements[fn.index];
    for (const other of code.syntax === 'elixir'
      ? code.named.get(fn.name)!
      : [])
      if (
        other.index < fn.index &&
        other.params.length === fn.params.length &&
        code.statements[other.index].parent === parent
      )
        all.push(readerOf({ ...q, numbers, fn: other }).guard().yes);
    return { boxes: join(all), used: [...reader.used] };
  };
  const { boxes } = endsWith();
  const defaults = fn.params
    .map(({ name }) => {
      const own = defaultFor({ code, fn, name });
      return [name, numberIn(own, (name) => q.numberOf(code, name))] as const;
    })
    .filter(([name, n]) => name !== q.name && !Number.isNaN(n));
  const more = defaults.length > 0 ? endsWith(new Map(defaults)) : null;
  return [
    ...boxes.map((box) => ({ box })),
    ...(more?.boxes ?? [])
      .filter((box) => !boxes.some((x) => holdsAll(x, box)))
      .map((box) => ({ box, without: more!.used })),
  ]
    .filter(
      ({ box: [from, to, few, many] }) =>
        from > 1 || to < Infinity || few > 1 || many < Infinity
    )
    .map(({ box, ...x }) => ({ ...x, kind: `ends ${box.join(' ')}` as Range }));
}
