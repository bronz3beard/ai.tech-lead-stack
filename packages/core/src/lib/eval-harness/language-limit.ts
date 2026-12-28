/**
 * Whether what a call sends to a model is limited in length, in the languages
 * that are not parsed. It is only when every value that is sent is a text with
 * a listed check of its length before the call, a listed cut, or written out in
 * the file. Pure.
 */
import {
  AND_OR,
  around,
  assignmentIn,
  boundIn,
  type Call,
  type Condition,
  callsIn,
  childrenOf,
  conditionOf,
  LOGS,
  numberIn,
  numbersIn,
  pathsIn,
  raises,
  rebinds,
  rootOf,
  valueAt,
  wordsOf,
} from './language-expressions';
import { isWrap, OPTIONS, valuesIn, withoutKeys } from './language-options';
import { type Code, type Fn, split } from './language-statements';

/* ---------- the listed forms ---------- */

const P = '(?<![\\w.$@])([\\w.$@]+)';
/** The least that is a limit for a text, not for a number of items. */
const LEAST = 50;
/** Tells a limit that limits something. */
type IsSize = (text: string) => boolean;
/** `q[:MAX]`, `q[0, MAX]`, `q[..MAX]`, `q[-MAX:]`. */
const SLICE = new RegExp(
  `${P}\\s?\\[\\s*(?:(?:0\\s*)?(?::|\\.\\.[.=<]?|,)\\s*([^[\\]:]+)|-\\s*([^[\\]:]+?)\\s*:)\\s*\\]`,
  'g'
);
/** `q.take(MAX)`, `q.slice(0, MAX)`: the size comes last. */
const CUTS_ITSELF =
  /^(.+?)(?:\.chars\(\))?\.(?:slice|substring|Substring|prefix|take|truncate|first|byteslice|takeLast|suffix)$/;
/** `mb_substr(q, 0, MAX)`, `StringUtils.left(q, MAX)`. */
const CUTS_FIRST =
  /^\\?(?:mb_substr|substr|mb_strcut|mb_strimwidth|textwrap\.shorten|String\.slice|Str::limit|StringUtils\.(?:left|truncate|abbreviate))$/;

/** `limit=4000`, `limit: 4000`, but not `Limits::MAX`. */
const withoutLabel = (arg: string) => arg.replace(/^\w+\s*(?:=|:(?!:))\s*/, '');
/** The value a call cuts to a listed size, or null. */
function cutBy(call: Call, isSize: IsSize): string | null {
  const args = split(call.args).map(withoutLabel);
  const value = CUTS_FIRST.test(call.path)
    ? args.shift()
    : CUTS_ITSELF.exec(call.path)?.[1];
  // `q.substring(4000)` keeps the rest.
  const isFromStart = /slice|substr/i.test(call.path)
    ? args[0] === '0'
    : args.length === 1 || args[0] === '0';
  return value && isFromStart && isSize(args.at(-1)!) ? value.trim() : null;
}

/** One item less in a list: `q.pop(0)`, `q.remove(0)`. */
const DROPS_ONE =
  '\\.(?:pop\\w*\\(|(?:remove|(?:r|R)emoveAt)\\(0\\)|removeFirst\\()';
const COUNTS =
  /(?:count|num|estimate|calculate)\w*[tT]okens?\w*\s*\(|[tT]oken(?:_?[cC]ount|s_?[iI]n|_?[lL]en)\w*\s*\(|\.encode\s*\(/;
const MEASURES =
  /(?<![\w.])(?:len|strlen|mb_strlen|byte_size|utf8\.RuneCountInString)\s*\(|\.(?:length|Length|count|size|len|bytesize)(?!\w)/;
const measures = (text: string) => MEASURES.test(text) || COUNTS.test(text);

/** `len(q) / 4 > MAX`: the text it measures, and whether it holds for one that
 * is too long. */
function sizeIn(part: string, isSize: IsSize) {
  const m = /^([^<>]*[^<>=!-])([<>])=?([^<>]*)$/.exec(part);
  if (!m) return null;
  const isLeft = measures(m[1]);
  const [value, other] = isLeft ? [m[1], m[3]] : [m[3], m[1]];
  const names = pathsIn(
    value.replace(/\b(?:utf8|enc\w*|tokenizer|String)\b\.?/g, '')
  );
  // `len(q) / 1024 > 4000`: some millions.
  const isScaled = /\d[\d_]/.test(value);
  if (!measures(value) || isScaled || names.length !== 1 || !isSize(other))
    return null;
  return {
    name: names[0],
    isOver: (m[2] === '>') === isLeft,
    isTokens: COUNTS.test(value),
  };
}

const TEXT_TYPE =
  /^(?:&|\?|(?:Optional|Annotated)\[|'\w+\s)*(?:str|string|String|CharSequence)\b(?!\s*\[)/;
const NO_TEXT_TYPE =
  /^(?:\*|&)*(?:u?int\d*|[iu](?:32|64|size)|float\d*|f32|f64|double|Double|bool(?:ean)?|Int|Boolean|context\.Context|CancellationToken)\b/;
/** Names of a text where no type says it. */
const UNTYPED = /^(?:python|ruby|elixir|php)$/;
const TEXT_NAME =
  /^(?:[a-z]|txt|str|doc)$|query|question|prompt|text|content|message|msg|body|input|document|clipped|trimmed|safe|article|summary|note|email/i;
/** The name may be that of a list, whose length counts its items. */
const MAY_BE_LIST = /s$|list|histor|batch|chunk|context/i;

/* ---------- the way back from the call ---------- */

interface Place {
  code: Code;
  fn: Fn | undefined;
  /** The statement that makes the call. */
  at: number;
}
export interface Sent extends Place {
  /** Where what is sent stands in the file. */
  from: number;
  to: number;
}

const OWN_NAME = /^(?:let|va[lr])\b|:=/;
/** How far a value is followed back. */
const MAX_DEPTH = 8;
interface Piece {
  from: number;
  to: number;
  i: number;
  depth: number;
}

/** They put more into what they are called on. */
const ADDS =
  /^(?:append|push|add|extend|insert|concat|prepend|unshift|write|update|put|set|merge)\w*!?$/i;
/** Calls that change a text and never its length much, or that read one. */
const HARMLESS =
  /^(?:join\w*|implode|[rR]eplace\w*|gsub|sub|str_replace|\w*(?:[lL]ower|[uU]pper)\w*|get\w*|now|today|read\w*|open|append|push|add)$/;

/** The statement that proves the limit, `unseen` when a function of another
 * file has a hand in what is sent, or null. */
export function limitOf(sent: Sent): number | 'unseen' | null {
  const { isLimited, isUnseen, proof } = reader(sent, 0).read(sent);
  return isLimited ? proof : isUnseen ? 'unseen' : null;
}

/** The longest function that is read as a helper, and how many deep. */
const MAX_HELPER = 40;
const MAX_LEVEL = 2;

/** Reads the values of one function on their way to statement `at`. */
function reader({ code, fn, at }: Place, level: number) {
  const { statements, syntax, lexed } = code;
  const start = fn?.index ?? -1;
  const outer = around(statements, at);
  let proof: number | null = null;
  let isUnseen = false;
  const isOnWay = (i: number) =>
    outer.includes(statements[i].parent) || statements[i].parent === start;
  const params = new Map(fn?.params.map((p) => [p.name, p.type]));

  /** The caller may give a parameter any value. Those of a helper were looked
   * at where it is called. */
  const sizeOf = (name: string) => {
    const size = numbersIn(code).get(name);
    if (!params.has(name)) return size;
    return level > 0 ? (size ?? LEAST) : undefined;
  };
  const isSize: IsSize = (text) => {
    // `min(len(q), 4000)`
    const least = /\bmin\s*\(((?:[^()]|\([^()]*\))*)\)\s*$/i.exec(text)?.[1];
    if (least) return split(least).some(isSize);
    const size = numberIn(text, sizeOf);
    return size >= LEAST && size < 10_000_000;
  };

  const isText = (name: string) => {
    const type = params.get(name);
    return type
      ? TEXT_TYPE.test(type)
      : UNTYPED.test(syntax) && TEXT_NAME.test(name) && !MAY_BE_LIST.test(name);
  };
  /** Puts what a name was set to in its place: `n` in `n > MAX`. */
  const spelled = (part: string, i: number) => {
    for (const name of pathsIn(part)) {
      const later = new Set<string>();
      for (let n = i - 1; n > start; n--) {
        const set = assignmentIn(statements[n].text);
        if (!set) continue;
        if (set.names[0] === name) {
          const isSure = isOnWay(n) && !conditionOf(code, n);
          const isOld = pathsIn(set.right).some((x) => later.has(x));
          if (measures(set.right) && isSure && !isOld)
            return part.replace(name, `(${set.right})`);
          break;
        }
        for (const x of set.names) later.add(x);
      }
    }
    return part;
  };
  /** A branch at `i` that leaves or cuts when `name` is too long. */
  const checks = (i: number, name: string, isHelper = false): boolean => {
    const { text } = statements[i];
    const c = conditionOf(code, i);
    if (refuses(i, name)) return true;
    if (!c || (c.isIf ? /&&|\band\b/ : /\|\||\bor\b/).test(c.test))
      return false;
    return c.test.split(AND_OR).some((part) => {
      const size = sizeIn(spelled(part.trim(), i), isSize);
      if (size?.name !== name || size.isOver !== c.isIf) return false;
      if (!size.isTokens && !isText(name)) return false;
      if (/^while\b/.test(text))
        return (
          size.isTokens &&
          c.branch.some((s) =>
            new RegExp(`(?<!\\w)${name}${DROPS_ONE}`).test(s)
          )
        );
      return c.branch.some((s) => {
        if (raises(s, code) || (!isHelper && /^return\b/.test(s))) return true;
        const set = assignmentIn(s);
        if (set?.names[0] !== name || set.adds) return false;
        // `if … { q := q[:MAX] }`: another variable, only in the branch.
        if (syntax === 'elixir' || OWN_NAME.test(s)) return false;
        const { rest } = cutsIn(set.right);
        return pathsIn(rest.replace(/(?<!\w)\w+\.decode\(/, '(')).length === 0;
      });
    });
  };

  /** The short function of this file that a call names, and what it is given.
   * The limit may be one of its parameters. */
  const helperOf = (c: Call) => {
    const named = code.named.get(c.name) ?? [];
    const [f] = named;
    const args = split(c.args).map(withoutLabel);
    const isGood =
      named.length === 1 &&
      level < MAX_LEVEL &&
      !/\basync\b|Task/.test(statements[f.index].text) &&
      statements[f.index].last - f.index <= MAX_HELPER &&
      args.slice(1).every(isSize);
    return isGood ? { f, args } : null;
  };
  /** `fit(q, 3000)`: everything that the function returns is limited. */
  const isFitted = (c: Call): boolean => {
    const f = helperOf(c)?.f;
    if (!f) return false;
    const out = returnsOf(code, f).map((i) => {
      const { text } = statements[i];
      const { from, to } = valueAt(code, i);
      const skip = /^(?:return\b\s*)?/.exec(text)![0].length;
      return reader({ code, fn: f, at: i }, level + 1).read({
        from: from + skip,
        to,
      });
    });
    return out.every((r) => r.isLimited) && out.some((r) => r.proof !== null);
  };
  /** `fit(q, 3000)` as a statement: the function raises when `name` is too
   * long, and in Go or Rust the error is handed on. */
  const refuses = (i: number, name: string): boolean => {
    const { text } = statements[i];
    const c = conditionOf(code, i);
    const next = statements[i + 1] && conditionOf(code, i + 1);
    const goes = syntax !== 'go' ? !c : leavesOnError(c ?? next);
    if (!goes || (syntax === 'rust' && !/\?\s*$/.test(text))) return false;
    return callsIn(text, code).some((call) => {
      const { f, args } = helperOf(call) ?? {};
      if (!f || args?.[0]?.replace(/^&/, '') !== name || !f.params[0])
        return false;
      // `check = lambda: fit(q)`, `create_task(fit(q))`
      if (
        !/^(?:(?:await|try|if)\s+|:?\w+\s*:?=\s*)*$/.test(
          text.slice(0, call.from)
        )
      )
        return false;
      const { checks } = reader({ code, fn: f, at: f.index }, level + 1);
      return childrenOf(statements, f.index).some((n) =>
        checks(n, f.params[0].name, true)
      );
    });
  };
  const leavesOnError = (c: Condition | null | undefined) =>
    /^err\s*!=\s*nil$/.test(c?.test ?? '') &&
    !!c?.branch.some((s) => /^return\b/.test(s));

  /** What a text cuts, and the text without it. */
  const cutsIn = (text: string) => {
    const cuts: string[] = [];
    const drop = (all: string, name: string, isGood: boolean) => {
      if (!isGood) return all;
      cuts.push(name.replace(/^[&$@]+/, ''));
      return ' '.repeat(all.length);
    };
    let rest = text.replace(SLICE, (all, name, size, end) =>
      drop(all, name, isSize(size ?? end))
    );
    for (const c of callsIn(text, code)) {
      const name = cutBy(c, isSize);
      if (name)
        rest =
          rest.slice(0, c.from) +
          drop(rest.slice(c.from, c.close + 1), name, true) +
          rest.slice(c.close + 1);
    }
    return { cuts, rest };
  };

  const isElsewhere = (c: Call) =>
    !HARMLESS.test(c.name) &&
    !isWrap(c, code, c.args) &&
    !code.named.has(c.name);

  /** Every value in a piece of the file is limited where statement `i` is. */
  const isLimited = (q: Piece): boolean => {
    const { from, to, i, depth } = q;
    const own = withoutKeys({
      code: code.text.slice(from, to),
      raw: lexed.uncommented.slice(from, to),
      keys: OPTIONS,
    });
    const { cuts, rest } = cutsIn(own);
    if (!cuts.every(isText)) return false;
    if (cuts.length > 0) proof ??= i;
    let text = rest;
    for (const c of callsIn(rest, code))
      if (isFitted(c)) {
        proof ??= i;
        text =
          text.slice(0, c.from) +
          ' '.repeat(c.close + 1 - c.from) +
          text.slice(c.close + 1);
      }
    // `q.length > MAX ? q.substring(0, MAX) : q`
    for (const part of text.split(/[?:]|\belse\b/)) {
      const size = sizeIn(part, isSize);
      if (!size) continue;
      const whole = new RegExp(`(?<![\\w.])${size.name}(?![\\w.])`, 'g');
      // The whole text may only stand where it is short enough.
      const last = /^[\s\S]*(?::|\belse\b)([\s\S]*)/.exec(text)?.[1] ?? '';
      if (last.search(whole) >= 0 !== size.isOver) return false;
      text = text.replace(part, ' ').replace(whole, ' ');
    }
    const others = callsIn(text, code).filter((c) => !isWrap(c, code, text));
    isUnseen ||= others.some(isElsewhere);
    const names = [...new Set(valuesIn(text, code))].map((n) =>
      isBound(n, i, depth)
    );
    return others.length === 0 && names.every(Boolean);
  };

  /** One name is limited, written out or no text. */
  const isBound = (name: string, i: number, depth: number): boolean => {
    if (depth > MAX_DEPTH) return false;
    const root = rootOf(name);
    if (rebinds(statements[i].text, root) || isShared(root)) return false;
    for (let n = i - 1; n > start; n--) {
      const s = statements[n];
      // `if n > MAX` with `n = count_tokens(q)` does not name `q`.
      const isNamed = wordsOf(s).has(root);
      if (!isNamed && !/[<>]/.test(s.text)) continue;
      if (rebinds(s.text, root)) return false;
      const by = isOnWay(n) ? n : s.parent;
      if (isOnWay(by) && checks(by, name)) return (proof ??= by) >= 0;
      if (!setsIt(n, root)) continue;
      const set = assignmentIn(s.text);
      // A branch or a loop may have changed it.
      if (by !== n || conditionOf(code, n) || !set) return false;
      if (!set.adds && !set.names.includes(name)) return false;
      const isGood = isLimited({ ...valueAt(code, n), i: n, depth: depth + 1 });
      if (!isGood || !set.adds) return isGood;
    }
    const type = params.get(root);
    // `question.text`: the type of `question` may declare a limit.
    isUnseen ||= !!type && name !== root && !declares(code, type);
    if (type !== undefined) return NO_TEXT_TYPE.test(type);
    return !!writtenIn(code).get(name);
  };
  /** Another name holds the same value, and the value is changed:
   * `last = messages[-1]`, `last["content"] = doc`. */
  const isShared = (root: string) => {
    const isIt = new RegExp(
      `^[\\s&*$@]*(?:mut\\s+)?${root}(?![\\w(])[^(+:,]*$`
    );
    const names = new Set<string>();
    for (let n = start + 1; n < at; n++) {
      if ([...names].some((x) => changes(n, x))) return true;
      const set = assignmentIn(statements[n].text);
      if (set && !set.adds && isIt.test(set.right))
        for (const x of [root, ...set.names]) names.add(rootOf(x));
    }
    return false;
  };
  /** The statement adds to the value of the variable, puts something into it or
   * hands it to something unknown. */
  const changes = (n: number, root: string) => {
    const { text } = statements[n];
    const isIt = (x: string | undefined) => rootOf(x ?? '') === root;
    const set = assignmentIn(text);
    if (set?.adds && set.names.some(isIt)) return true;
    const isPlain =
      !set && !outer.includes(n) && !conditionOf(code, n) && !LOGS.test(text);
    const gets = callsIn(text, code).filter((c) =>
      isIt(pathsIn(c.path)[0])
        ? isPlain || ADDS.test(c.name)
        : isPlain && split(c.args).some((a) => isIt(pathsIn(a)[0]))
    );
    isUnseen ||= gets.some(isElsewhere);
    return gets.length > 0;
  };
  /** The same, or it sets the variable. */
  const setsIt = (n: number, root: string) => {
    const { text } = statements[n];
    const names = [
      ...(assignmentIn(text)?.names ?? []),
      ...boundIn(text, syntax),
    ];
    return names.some((x) => rootOf(x) === root) || changes(n, root);
  };

  const read = ({ from, to }: Pick<Sent, 'from' | 'to'>) => {
    let isGood = isLimited({ from, to, i: at, depth: 0 });
    // The next round of a loop may send more.
    const sent = pathsIn(code.text.slice(from, to)).map(rootOf);
    const loop = outer.filter((p) => p > start);
    for (let n = at + 1; n <= statements[loop.at(-1) ?? at].last; n++)
      isGood &&= !sent.some((x) => setsIt(n, x));
    return { isLimited: isGood, isUnseen, proof };
  };
  return { checks, read };
}

const declares = ({ statements }: Code, type: string) =>
  statements.some(
    ({ text }) =>
      /\b(?:class|struct|record|type)\s/.test(text) && text.includes(type)
  );

/** The statements that give back what a function returns, without errors. */
function returnsOf(code: Code, { index }: Fn): number[] {
  const { statements, syntax } = code;
  const end = statements[index].last;
  const out: number[] = [];
  for (let i = index + 1; i <= end; i++)
    if (/^return\b/.test(statements[i].text)) out.push(i);
  const last = childrenOf(statements, index).at(-1);
  if (last !== undefined && /^(?:ruby|rust)$/.test(syntax)) out.push(last);
  return out.filter((i) => !raises(statements[i].text, code));
}

const written = new WeakMap<Code, ReadonlyMap<string, boolean>>();
/** The names that a file sets once, to a written text or something else. */
function writtenIn(code: Code): ReadonlyMap<string, boolean> {
  const known = written.get(code);
  if (known) return known;
  const constants = new Map<string, boolean>();
  let end = -1;
  for (const [i, { text, last }] of code.statements.entries()) {
    // What a function sets is no constant, and may change one: `self.x = …`.
    if (code.heads.has(i)) end = Math.max(end, last);
    // Elixir: `@system "…"`
    const attribute = /^@(\w+)\s+["'\d]/.exec(text)?.[1];
    const set = assignmentIn(text);
    const isWritten =
      !set || (!/[([]/.test(set.right) && pathsIn(set.right).length === 0);
    for (const name of attribute ? [attribute] : (set?.names ?? []))
      constants.set(name, isWritten && !constants.has(name) && i > end);
  }
  written.set(code, constants);
  return constants;
}

/** Words of a limit, in code that comes before the call. */
const LOOKS =
  /trunc|clip|ThrowIf|shorten|slice|substr|\.prefix|\.suffix|abbreviat|ellips|limit(?!er)|budget|compact|summar|prune|too_?(?:long|large)|chunk|split_?text|fit_|cap_|\.take|max_?(?:len|char|input|context|prompt)|num_ctx|count\w*tokens?|tokens?_?(?:count|len|in|of|usage)|(?<!JSON\w*\(\)\.)\bencode\(|validat|sanit|guard_|ensure|check_?(?:len|size|input|q)|[\w)\]?!]\s?\[(?:[^[\]{}\n]*(?:(?<!:):(?!:)|\.\.)[^[\]{}\n]*|\s*-?\w+\s*,\s*[\w.]+\s*)\]|\.(?:first|last)\(/i;
/** Whether a statement looks like a limit for something. */
export function looksLimited(code: Code, i: number): boolean {
  const { text } = code.statements[i];
  if (LOGS.test(text)) return false;
  return (
    LOOKS.test(text) ||
    (MEASURES.test(text) &&
      (assignmentIn(text) !== null ||
        /(?<![<>=!-])[<>]=?(?![<>])(?!\s*[01](?!\d))/.test(
          text.replace(/<[\w.:, ]*>(?=[({[])/g, '')
        )))
  );
}
