/**
 * Names, calls and conditions in one statement of a language that is not
 * parsed. Pure.
 */
import {
  closing,
  type Fn,
  type Code,
  split,
  type Statement,
  type Syntax,
} from './language-statements';

/** What was found for a name in a file: a test file asks again and again. */
export const once = <T>(find: (code: Code, name: string) => T) => {
  const files = new WeakMap<Code, Map<string, T>>();
  return (code: Code, name: string): T => {
    const known = files.get(code) ?? new Map<string, T>();
    files.set(code, known);
    if (!known.has(name)) known.set(name, find(code, name));
    return known.get(name)!;
  };
};

const L = '\\p{L}\\p{N}_';
const NAME = `[\\p{L}_][${L}]*`;
const PATH = new RegExp(`${NAME}(?:\\s{0,2}[?!]?\\.${NAME})*`, 'gu');
/** Words that are no variable. */
const WORDS = new Set(
  (
    'if else elif elsif unless for foreach while until do then return await ' +
    'async new try catch except rescue ensure finally throw raise throws not ' +
    'and or in is as let const final mut func fun fn def defp lambda ' +
    'case when switch default guard with using true false True False null nil ' +
    'None import public private void yield break continue'
  ).split(' ')
);
/** Words about a value, which some languages write without brackets. */
const IS_ABOUT =
  /^(?:nil|empty|strip|to_s|len|chars|length|Length|size|bytesize|count)$/;

/** The variables a text reads, with the members they name: `req.query`. The
 * name of a function, of a method and of an argument is left out; a method that
 * takes nothing is a member (`answer.getStatus()`). */
export function pathsIn(source: string): string[] {
  const text = source
    // PHP: `$a . $b` are two.
    .replace(/\.(?=\s*\$)/g, ',')
    .replace(/[$@]/g, ' ');
  const out: string[] = [];
  for (const m of text.matchAll(PATH)) {
    const parts = m[0].split(/\s{0,2}[?!]?\./);
    const end = m.index + m[0].length;
    const next = text.slice(end, end + 40);
    // The mark of a string: `f"…"`.
    if (/^[fFrRbBuU]{1,2}$/.test(m[0]) && /^#*["']/.test(next)) continue;
    const isCalled = /^[!?]?\s*\(/.test(next);
    const all = parts.length;
    while (parts.length > 1 && IS_ABOUT.test(parts.at(-1)!)) parts.pop();
    if (parts.length < all) {
      // `q.strip.length`: about `q`.
    } else if (isCalled && (all === 1 || !/^\(\s*\)/.test(next))) parts.pop();
    else if (/^(?:\s*=(?![=~>])|:\s)/.test(next)) {
      const before = text.slice(Math.max(0, m.index - 40), m.index).trimEnd();
      if (before === '' || /[(,{[<|]$/.test(before)) continue;
    }
    if (parts.length > 0 && !WORDS.has(parts[0])) out.push(parts.join('.'));
  }
  return out;
}
export const rootOf = (name: string) => name.split('.', 1)[0];

export const wordsIn = kept<readonly string[]>(
  (text) => text.match(/[\p{L}_]\w*/gu) ?? []
);
export interface Call {
  /** The last name: `create`. */
  name: string;
  /** All of it, without spaces: `client.responses.create`. */
  path: string;
  /** `Answer` in `Deserialize<Answer>(`. */
  type: string;
  /** Where the expression it ends starts. */
  from: number;
  close: number;
  args: string;
}
const isWord = (c: string | undefined) =>
  c !== undefined && /[\p{L}\p{N}_$@\\]/u.test(c);
const NOT_CALLED = new Set(
  (
    'if elif elsif unless for foreach while until switch match when catch ' +
    'return in and or not await function fn func fun using lock try val ' +
    'var let'
  ).split(' ')
);

/** Keeps what was read of the last texts: the checks ask for the same ones again
 * and again. */
export function kept<T>(read: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    const own = known.get(text);
    if (own !== undefined) return own;
    if (known.size > 1_000) known.clear();
    const now = read(text);
    known.set(text, now);
    return now;
  };
}
/** Every call with brackets, inner ones first. */
export const callsIn = kept<readonly Call[]>(readCalls);
function readCalls(text: string): Call[] {
  const out: Call[] = [];
  const open: (Omit<Call, 'close' | 'args' | 'path'> & {
    at: number;
    nameEnd: number;
  })[] = [];
  /** Where the expression that ends at this bracket starts. */
  const starts = new Map<number, number>();
  for (let i = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) {
      let end = i;
      while (/\s/.test(text[end - 1] ?? '')) end--;
      let type = '';
      if (text[end - 1] === '>') {
        let depth = 0;
        let j = end - 1;
        for (; j >= Math.max(0, end - 200); j--) {
          if (text[j] === '>') depth++;
          else if (text[j] === '<' && --depth === 0) break;
        }
        if (depth === 0) {
          type = text.slice(j + 1, end - 1);
          end = j;
          if (text.slice(end - 2, end) === '::') end -= 2;
        }
      }
      let from = end;
      const nameEnd = end;
      if (/[?!]/.test(text[from - 1] ?? '')) from--;
      while (isWord(text[from - 1])) from--;
      const name = text.slice(from, end);
      // `create(…).text(`: on to the start of the whole chain.
      for (;;) {
        const joint = /(?:[?!]?\.|::)\s*$/.exec(
          text.slice(Math.max(0, from - 40), from)
        );
        if (!joint) break;
        const spaced = from - joint[0].length;
        let at = text.slice(Math.max(0, spaced - 40), spaced).trimEnd().length;
        at += Math.max(0, spaced - 40);
        from = starts.get(at - 1) ?? from;
        if (!isWord(text[at - 1])) break;
        while (isWord(text[at - 1])) at--;
        from = at;
      }
      open.push({ at: i, name, type, from, nameEnd });
    } else if (')]}'.includes(text[i])) {
      const top = open.pop();
      if (!top) continue;
      starts.set(i, top.from);
      if (text[top.at] !== '(' || !top.name || NOT_CALLED.has(top.name))
        continue;
      const { at, nameEnd, ...call } = top;
      const path = text.slice(call.from, nameEnd).replace(/\s+/g, '');
      out.push({ ...call, path, close: i, args: text.slice(at + 1, i) });
    }
  }
  return out;
}

export interface Assignment {
  /** The names it sets, with their members. */
  names: readonly string[];
  /** It adds to what was there: `+=`, `x.y = `. */
  adds: boolean;
  right: string;
}
/** The first `=` of a statement outside brackets, or null. */
export const assignmentIn = kept(readAssignment);
function readAssignment(text: string): Assignment | null {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    if (depth > 0 || !(c === '=' || c === '<')) continue;
    const isArrow = text.startsWith('<-', i);
    // Ruby: `history << message`
    if (/^<<\s/.test(text.slice(i, i + 3)))
      return {
        names: targetsIn(text.slice(0, i)),
        adds: true,
        right: text.slice(i + 2),
      };
    if (c === '<' && !isArrow) continue;
    if (/[=~>]/.test(text[i + 1] ?? '')) continue;
    if (/[=!<>]/.test(text[i - 1] ?? '')) continue;
    const left = text.slice(0, i).replace(/:$/, '');
    const op = /(?:[+\-*/%|&^.]|\?\?)$/.exec(left);
    const names = targetsIn(left);
    return {
      names,
      adds:
        !!op ||
        names.some((n) => n.includes('.')) ||
        // `*text = `, `messages[-1] = `, but not `x: list[str] = `
        /^\s*\*|^[^\s:]+\[[\s\S]*\]\s*$/.test(left),
      right: text.slice(i + (isArrow ? 2 : 1)),
    };
  }
  return null;
}
/** Where the value stands that statement `i` sets, up to a block in it. */
export function valueAt({ text, statements }: Code, i: number) {
  const { at, end, last } = statements[i];
  const own = text.slice(at, end);
  const from = end - (assignmentIn(own)?.right ?? own).length;
  return { from, to: last > i ? statements[i + 1].at : end };
}
/** The names on the left of a `=`. */
function targetsIn(source: string): string[] {
  const left = source
    // `if more: q = load(q)`, `when Long then q = more`, `Long => q = more`
    .replace(/^(?:if|elif|else|while|for|case)\b[\s\S]*?:\s+/, '')
    .replace(/^[^{]*\s(?:=>|->|then)\s/, '')
    .replace(/<[^=]{0,200}>/, ' ')
    .replace(/[$@]/g, ' ')
    // `data: dict[str, list[str]]`
    .replace(/^((?:\w+\s+)?[\w.]+):\s[\s\S]*$/, '$1')
    .trim();
  // `{:ok, %{"status" => s}}`, `Some(x)`, `(data, _)`
  if (/[({[]/.test(left.replace(/\[[^[\]]*\]\s*$/, '')))
    return pathsIn(left.replace(/:\w+/g, ' '));
  return split(left)
    .map((part) => part.replace(/\[[^[\]]*\]\s*$/, '').replace(/:[\s\S]*$/, ''))
    .flatMap((part) => {
      const m = new RegExp(
        `(${NAME}(?:\\s{0,2}\\.${NAME})*)[?!]?\\s*[+\\-*/%|&^.<>]*$`,
        'u'
      ).exec(part.trim());
      return m ? [m[1].replace(/\s+/g, '')] : [];
    });
}

/** What a statement sets inside brackets or behind its first `=`:
 * `docs.ForEach(d => text += d)`. In Python and Kotlin `ask(q = q)` names an
 * argument. */
const setsInside = (needsOp: boolean) => {
  const op = '(?:[-+*/%|&^.:]|\\?\\?)';
  return new RegExp(
    `(?<![\\w.])(\\w+)(?:(?:(?:\\??\\.\\w+|\\[[^\\]]*\\])+\\s*${op}?|\\s*${op}${needsOp ? '' : '?'})=(?![=~>])|\\s*<<\\s)`,
    'g'
  );
};
const SETS_INSIDE = setsInside(false);
const SETS_BY_SIGN = setsInside(true);
/** The names a statement sets in another way: `for x in`, `&x`, `out x`,
 * `x++`, and those that a block gets: `do |x|`, `{ x ->`. */
export function boundIn(text: string, syntax: Syntax): string[] {
  const head = text.slice(0, 2_000);
  // `for (final String x in`, `for k, v in`: the last word of each.
  const loop = /^for(?:each)?\b([^;]*?)\s(?:in|:)\s/.exec(head)?.[1] ?? '';
  const inner = assignmentIn(head)?.right ?? head;
  const inside = /^(?:python|kotlin)$/.test(syntax)
    ? SETS_BY_SIGN
    : SETS_INSIDE;
  const forms = [
    /^foreach\s*\([\s\S]*?\bas\s+(?:\$?(\w+)\s*=>\s*)?&?\$?(\w+)/,
    /^(?:(?:async\s+)?with|except)\s[\s\S]*?\bas\s+(\w+)/,
    /\b(?:out|ref)\s+(?:[\w<>?]+\s+)?(\w+)/,
    /(\w+)(?:\+\+|--)/,
    /(?:\+\+|--)\$?(\w+)/,
    /\|([^|]*)\|$/,
    /^(\w+(?:,\s*\w+)*)\s*->/,
    // Rust fills only what it gets as `&mut`.
    syntax === 'rust' ? /&mut\s+([\w.]+)/ : /[(,]\s*&([\w.]+)/,
  ];
  return forms
    .flatMap((form) => form.exec(head)?.slice(1) ?? [])
    .concat([...inner.matchAll(inside)].map((m) => m[1]))
    .concat(loop.split(',').map((part) => part.trim().split(/\s+/).at(-1)!))
    .flatMap((names) => pathsIn(names ?? ''));
}

/** `4_000`, `4 * 1024`, a name with a known size; NaN for all else. */
export const numberIn = (
  text: string,
  sizeOf: (name: string) => number | undefined
) =>
  text.split('*').reduce((product, part) => {
    const word =
      /^[\s(]*[$@]*(?:\w+(?:\.|::))*(\w+)[\s)]*$/.exec(part)?.[1] ?? '';
    if (word === '') return NaN;
    const digits = /^(\d[\d_]*)(?:[lL]|usize)?$/.exec(word)?.[1];
    const size = digits ? Number(digits.replace(/_/g, '')) : sizeOf(word);
    return product * (size ?? NaN);
  }, 1);
const numbers = new WeakMap<Code, ReadonlyMap<string, number>>();
const SETS =
  /(?<!\w)(\w+)(?:\s*:\s*(?:\w+\[)?(?:[Uu]?[Ii]nt\d*|[iu]\d+|usize)\]?|\s+u?int\d*)?\s*([-+*/%|&^?]*):?=([^\n;,)}\]]*)|@(\w+) +(\d\w*)/g;
/** The names that a file sets to written numbers only, with the largest: a name
 * alone, such as `MAX_CHARS`, says nothing about its value. */
export function numbersIn(code: Code): ReadonlyMap<string, number> {
  const known = numbers.get(code);
  if (known) return known;
  const out = new Map<string, number>();
  for (const m of code.text.matchAll(SETS)) {
    const [name, right] = [m[1] ?? m[4], m[3] ?? m[5]];
    // `self.max = max`: any number.
    const isOther = !!m[2] || wordsIn(right).includes(name);
    const size = isOther ? NaN : numberIn(right, (x) => out.get(x));
    out.set(name, Math.max(out.get(name) ?? 0, size));
  }
  numbers.set(code, out);
  return out;
}
/** The number that a file gives to a name, or NaN when that may change;
 * undefined for a name that it does not set. */
export function numberOfName(code: Code, name: string): number | undefined {
  const number = numbersIn(code).get(name);
  if (number === undefined) return undefined;
  const sets = new RegExp(
    `(?<![\\w.])${name}(?!\\w)[^\\n=;(){},]{0,40}=(?![=>~])`,
    'g'
  );
  // `class Asker(val least: Int = 10)`: another may be given.
  const isGiven = new RegExp(
    `(?<![\\w.])${name}(?!\\w)[^\\n=;(){},]{0,40}=\\s?[\\w.]+\\s*[,)]`
  );
  const isOne =
    (code.text.match(sets) ?? []).length < 2 &&
    (code.syntax === 'go' || !isGiven.test(code.text));
  return isOne ? number : NaN;
}
/** A text with the numbers that this file gives to its names: `range(3)`. */
export const withNumbers = (text: string, code: Code): string =>
  text.replace(/\b[\p{L}_]\w*(?!\s*=)/gu, (name) =>
    String(numbersIn(code).get(name) || name)
  );

/** A block or a function in the text has a parameter of that name: `|q|`,
 * `q -> …`, `(q) => …`, `lambda q: …`, `func(q string)`, `{ q in`. */
export const rebinds = (text: string, name: string): boolean => {
  const more = '(?:\\s*,\\s*\\w+)*';
  return new RegExp(
    `\\|[^|()]*${name}[^|()]*\\||${name}${more}\\)?\\s*(?:->|=>)|^${name}${more}\\s+in\\b|\\b(?:lambda|func)\\b[^:){]*${name}`
  ).test(text);
};

/** Whether statement `outer` holds `i` in one of its blocks. */
export const holds = (list: readonly Statement[], outer: number, i: number) =>
  outer < i && i <= list[outer].last;
/** The statements around `i`, inside out. */
export function around(list: readonly Statement[], i: number): number[] {
  const out: number[] = [];
  for (let p = list[i].parent; p >= 0; p = list[p].parent) out.push(p);
  return out;
}
/** The first of the marks above a function: `@retry`. */
export function topOf(list: readonly Statement[], fn: number): number {
  let i = fn;
  while (list[i - 1]?.text.startsWith('@')) i--;
  return i;
}
/** The statements that stand right in the blocks of `i`. */
export function childrenOf(list: readonly Statement[], i: number): number[] {
  const out: number[] = [];
  for (let n = i + 1; n <= list[i].last; n = list[n].last + 1) out.push(n);
  return out;
}

export interface Condition {
  /** `if`: its branch runs when the test holds. `unless`, `guard`, `require`:
   * when it does not. */
  isIf: boolean;
  test: string;
  /** Go: `err := check(q)` in `if err := check(q); err != nil`. */
  first: string;
  /** The statements that stand right in its branch. */
  branch: string[];
}
const IN_BRACKETS = /^(?:java|kotlin|csharp|php|dart)$/;
/** What stands between the test and the branch in the others. */
const THEN: Partial<Record<Syntax, RegExp>> = {
  ruby: /\bthen\b/,
  elixir: /,?\s{0,8}\bdo\b:?/,
};
/** They stop with an error, also in a release, when the test does not hold. */
const REQUIRES: Partial<Record<Syntax, RegExp>> = {
  kotlin: /^(?:require|check)$/,
  swift: /^precondition$/,
  rust: /^ensure!$/,
};

export function conditionOf(
  code: Code,
  i: number,
  text = code.statements[i].text
): Condition | null {
  const { statements, syntax } = code;
  // `raise TooLong if q.size > MAX`
  const after =
    syntax === 'ruby' && /^([\s\S]*[^\s=])\s(if|unless)\s([\s\S]+)$/.exec(text);
  if (after)
    return {
      isIf: after[2] === 'if',
      test: after[3],
      first: '',
      branch: [after[1]],
    };
  const head = /^(if|unless|guard(?!\()|while)\b\s*/.exec(text);
  if (!head) {
    const call = callsIn(text).find((c) => c.from === 0);
    if (!call || !REQUIRES[syntax]?.test(call.name)) return null;
    const [test = ''] = split(call.args);
    return { isIf: false, test, first: '', branch: ['throw'] };
  }
  const rest = text.slice(head[0].length);
  let end = rest.length;
  let tail = '';
  if (IN_BRACKETS.test(syntax)) {
    end = closing(rest, 0);
    tail = rest.slice(end + 1);
  } else if (syntax === 'python') {
    // The first `:` outside brackets, but not that of `:=`.
    end = split(rest.replace(/:=/g, '=='), ':')[0]?.length ?? 0;
    tail = rest.slice(rest.indexOf(':', end) + 1);
  } else {
    const m = (THEN[syntax] ?? /(?:\belse\s*)?\{\}/).exec(rest);
    end = m?.index ?? end;
    tail = m ? rest.slice(end + m[0].length) : '';
  }
  const parts = split(rest.slice(0, end).replace(/^\(/, ''), ';');
  const below = childrenOf(statements, i).map((n) => statements[n].text);
  tail = tail.replace('{}', '').trim();
  return {
    isIf: /^[iw]/.test(head[1]),
    test: parts.at(-1) ?? '',
    first: parts.slice(0, -1).join(';'),
    branch: tail === '' ? below : [tail],
  };
}

const ARMS =
  /(?:^|[=(]|\breturn)\s*(?:match|when)\b[\s\S]*\{\}|\b(?:case|cond)\b[\s\S]*\bdo$/;
/** Statement `i` is an arm with what it does on the same line, which may not
 * run: `else q = more`, `Long => q = more`. */
export const isArm = ({ statements }: Code, i: number): boolean =>
  /^(?:else|case|when)\b/.test(statements[i].text) ||
  ARMS.test(statements[statements[i].parent]?.text ?? '');
/** Statement `i` runs whenever its block does. */
export const isSure = (code: Code, i: number): boolean =>
  !conditionOf(code, i) &&
  !isArm(code, i) &&
  // `more and text = q`
  !/^for\b|^[^=]*\s(?:and|or|&&|\|\|)\s[^=]*=(?!=)/.test(
    code.statements[i].text
  );

/** The statement leaves with an error. */
const RAISES =
  /^(?:raise|throw|(?:\w+::)?bail!|sys\.exit|log\.Fatal\w*)(?!\w)|^\{:error|^(?:return\s+)?Err\(/;
/** Go: the last value that is given back is an error. */
const GIVES_ERROR =
  /^return\b(?:[\s\S]*,)?\s*(?:(err\w*)|\w*err(?:or)?s\.\w+\([\s\S]*|\w+\.Errorf\([\s\S]*)$/;
/** An error that is made on the spot, or one that is kept: `errShape`. */
const IS_ERROR =
  /^\s*&?(?:\w*err(?:or)?s\.\w+\(|\w+\.Errorf\(|(?:\w+\.)?(?:\w*Err(?:or)?\s*\{|[eE]rr[A-Z]\w*$))/;
/** What a function gives back last, before its block: `(a Answer, err error)` */
const LAST_IS_ERROR = /[\s(*.]\w*[eE]rr(?:or)?\)?\s*$/;
const sources = new WeakMap<Code, ReadonlyMap<number, number>>();
/** Go: for each `return …, err` the statement above it that sets the name. */
function sourcesOf(code: Code): ReadonlyMap<number, number> {
  const known = sources.get(code);
  if (known) return known;
  const out = new Map<number, number>();
  const ofFile = new Map<string, number>();
  let ofFunction = new Map<string, number>();
  let end = -1;
  for (const [i, { text, last, parent }] of code.statements.entries()) {
    if (parent < 0 && code.heads.has(i)) [ofFunction, end] = [new Map(), last];
    const name = GIVES_ERROR.exec(text)?.[1];
    const by = name && (ofFunction.get(name) ?? ofFile.get(name));
    if (typeof by === 'number') out.set(i, by);
    const names = /\bfunc\b|^var\s/.test(text)
      ? wordsIn(text)
      : (assignmentIn(text)?.names ?? []);
    for (const x of names) (i > end ? ofFile : ofFunction).set(x, i);
  }
  sources.set(code, out);
  return out;
}
/** Go: `return …, err` surely gives back an error. The name alone says nothing:
 * it may hold a text, no error yet, or an old one. */
function givesError(code: Code, i: number, name: string): boolean {
  const { statements } = code;
  const outer = around(statements, i);
  const fn = outer.find((p) => /\bfunc\b/.test(statements[p].text)) ?? i;
  const { text } = statements[fn];
  const gives = text.slice(0, Math.max(0, text.lastIndexOf('{}'))).slice(-200);
  if (!LAST_IS_ERROR.test(gives)) return false;
  const by = sourcesOf(code).get(i);
  // It is set in another file of the package.
  if (by === undefined) return true;
  const { text: set, parent } = statements[by];
  const right = new RegExp(`\\b${name}(?:\\s[\\w.*]+)?\\s*:?=(.*)`).exec(
    set
  )?.[1];
  // Made for the whole package, or right here.
  const isHere = by < outer.at(-1)! || parent === statements[i].parent;
  if (isHere && IS_ERROR.test(right ?? '')) return true;
  const isSet = new RegExp(
    `\\b${name}\\s*!=\\s*nil\\b|(?<!!)\\berrors\\.(?:Is|As)\\(\\s*${name}\\b`
  );
  return outer.some((p) => {
    const c = p >= by && p > fn ? conditionOf(code, p) : null;
    return !!c?.isIf && c.test.split(OR).every((part) => isSet.test(part));
  });
}
/** `i`: the statement, when the text is all of it. */
export const raises = (text: string, code: Code, i?: number) => {
  // Ruby: `raise TooLong if strict`
  if (/[^\s=]\s(?:if|unless)\s/.test(text)) return false;
  const last = code.syntax === 'go' && GIVES_ERROR.exec(text);
  if (last) return !last[1] || i === undefined || givesError(code, i, last[1]);
  return (
    RAISES.test(text) || (code.syntax === 'kotlin' && /^error\(/.test(text))
  );
};

/** Words and signs of a statement that may leave, choose or go round. */
export const TURNS =
  /\{\}|:$|(?<![\w.])(?:if|else|elsif|unless|for|foreach|while|until|loop|case|switch|match|when|return|break|continue|next|begin|do|and|or|guard)\b(?!:)|&&|\|\||\?/;
/** The error that the branch of statement `i` surely leaves with, or undefined:
 * before it stands nothing that may go another way. */
export const raisedIn = (branch: readonly string[], code: Code, i: number) => {
  const own = childrenOf(code.statements, i);
  const at = branch.findIndex((b, n) => raises(b, code, own[n]));
  const isPlain = branch
    .slice(0, Math.max(0, at))
    .every((b) => !TURNS.test(b) || /^retry\b/.test(b));
  return isPlain ? branch[at] : undefined;
};

/** The test is turned round: `!isset(…)`, `not len(q) > 9`. */
export const NOT = /^[\s(]*(?:!|not\b)/;
export const AND = /&&|\band\b/;
export const OR = /\|\||\bor\b/;
/** One blank between two words, and one sign for each `and` and `or`. In C#
 * these words stand in a pattern: `is null or ""`. */
export function withSigns(source: string, syntax: Syntax): string {
  const text = source.replace(/\s+/g, ' ');
  if (syntax === 'csharp') return text;
  return text
    .replace(/(?<=[\s)])and(?=[\s(])/g, '&&')
    .replace(/(?<=[\s)])or(?=[\s(])/g, '||');
}
/** The parts from which a condition is joined, or the one that it turns round;
 * null for one without parts. */
export function joinedIn(
  source: string,
  syntax: Syntax
): { sign: '&&' | '||' | '!'; parts: string[] } | null {
  const text = source.trim();
  if (text[0] === '(' && closing(text, 0) === text.length - 1)
    return { sign: '&&', parts: [text.slice(1, -1)] };
  // Swift: `guard !text.isEmpty, text.count > 9 else {`
  const signs = syntax === 'swift' ? [',', '||', '&&'] : ['||', '&&'];
  for (const sign of signs) {
    const parts = split(text, sign);
    if (parts.length > 1) return { sign: sign === '||' ? sign : '&&', parts };
  }
  const [turn] = /^(?:!(?!=)|not\b)/.exec(text) ?? [];
  return turn ? { sign: '!', parts: [text.slice(turn.length)] } : null;
}

/** What has to hold, or not, for code to come to a place. */
export interface Need {
  isIf: boolean;
  /** Empty when nobody can read it. */
  test: string;
}
/** Brackets in brackets, or choices on one line; no person writes more. */
const MAX_NEEDS = 20;
/** What a statement asks before a place in it: `text.isEmpty() ? "" : ask(`,
 * `isLong(text) && ask(`, or in Ruby behind it: `ask(text) if isLong(text)`. */
export function needsIn({
  before,
  after = '',
  syntax,
}: {
  before: string;
  after?: string;
  syntax: Syntax;
}): Need[] {
  const opened = [0];
  for (let i = 0; i < before.length; i++)
    if ('([{'.includes(before[i])) opened.push(i + 1);
    else if (')]}'.includes(before[i]) && opened.length > 1) opened.pop();
  const out = opened.slice(-MAX_NEEDS).flatMap((from, i, all) => {
    const level = before.slice(from, (all[i + 1] ?? before.length + 1) - 1);
    const own = from === 0 ? level : split(`${level} `).at(-1)!;
    return needsOf(`${withSigns(own.replace(LABEL, ''), syntax)} `, syntax);
  });
  const [, word, test] =
    (syntax === 'ruby' && /\s(if|unless)\s([\s\S]+)$/.exec(after)) || [];
  return word ? [...out, { isIf: word === 'if', test }] : out;
}
function needsOf(level: string, syntax: Syntax): Need[] {
  const out: Need[] = [];
  // `String own =`, `: String =`, `return`, `own -> `
  let rest = level.replace(
    /^(?:[^=<>!?&|(]*=>?(?![=~>])|\s?\w+ -> |\s?(?:return|await)\s)+/,
    ''
  );
  for (let n = 0; n < MAX_NEEDS; n++) {
    // `if (…) text else ask(`, `if …, do: ask(`
    const asked = /^\s?(?:else )?(if|unless)\b\s?/.exec(rest);
    if (asked) {
      rest = rest.slice(asked[0].length);
      const end = IN_BRACKETS.test(syntax)
        ? closing(rest, 0) + 1
        : (/,? do:? |\bthen\b/.exec(rest)?.index ?? Infinity);
      // It is in the condition itself.
      if (end > rest.length) continue;
      const other = /(?:^|\s)else\b:?/.exec(rest.slice(end));
      out.push({
        isIf: (asked[1] === 'if') === !other,
        test: rest.slice(0, end),
      });
      if (!other) return out;
      rest = rest.slice(end + other.index + other[0].length);
      continue;
    }
    const [test, ...then] = split(rest, ' ? ');
    if (then.length === 0) break;
    const [, ...other] = split(`${then.join(' ? ')} `, ' : ');
    out.push({ isIf: other.length === 0, test });
    rest = `${other.length > 0 ? other.join(' : ') : then.join(' ? ')} `;
  }
  // `text ?: `, `find(text) ?? `
  if (/\?[?:]\s?$/.test(rest)) out.push({ isIf: true, test: '' });
  const either = split(rest, '||');
  const all = split(either.pop()!, '&&').slice(0, -1);
  return [
    ...out,
    ...either.map((test) => ({ isIf: false, test })),
    ...all.map((test) => ({ isIf: true, test })),
  ];
}

const CHOICE =
  /(?:^|[=(>]\s?|\b(?:return|await)\s)(?:when|switch|match|case|cond)\b/;
/** What a statement chooses by: `text.length` in `when (text.length) {`, in
 * `text.Length switch {` and in `case String.length(text) do`. Empty when its
 * arms are conditions, and null for all else. */
export function choiceIn(source: string, syntax: Syntax): string | null {
  const text = source.replace(/\s+/g, ' ').trim();
  // Java: `case 0 -> {`; Ruby: `case text.size`
  const isWord = /^(?:ruby|elixir)$/.test(syntax);
  const [end] = /(?:\{\}| do)$/.exec(text) ?? [];
  if (/^case\b/.test(text) ? !isWord : !end) return null;
  const head = text.slice(0, text.length - (end?.length ?? 0)).trimEnd();
  const [, of] = /^(.*)\s(?:switch|\|> case)$/.exec(head) ?? [];
  const from = CHOICE.exec(head);
  if (of === undefined && !from) return null;
  const by =
    of?.split(/=>|(?<![=!<>])=(?![=>])|\breturn\b/).at(-1) ??
    head.slice(from!.index + from![0].length);
  return by.trim().replace(/^\(?true\)?$/, '');
}
/** The arms in a statement of a choice: `0, 1 -> text`, `case 0:`. In C# and
 * Dart all of them stand in one. */
export function armsIn(source: string): { pattern: string; own: string }[] {
  const out: { pattern: string; own: string }[] = [];
  let before: string[] = [];
  // Ruby: `else ask(text)`
  const text = source
    .replace(/^\s*(?:case|when)\s/, '')
    .replace(/^\s*else\b(?!\s*[-=]>)/, 'else ->');
  for (const part of split(text).filter(Boolean)) {
    const sign = ['=>', '->', ' then ', ': '].find(
      (sign) => split(`${part} `, sign).length > 1
    );
    const [last, ...own] = split(`${part} `, sign);
    before.push(last);
    if (!sign) continue;
    out.push({ pattern: before.join(', '), own: own.join(` ${sign} `) });
    before = [];
  }
  // Ruby: `when 10, 11`
  if (before.length > 0) out.push({ pattern: before.join(', '), own: '' });
  return out;
}

/** The name before an argument: `text: q`, `text = q`. */
export const LABEL = /^(\w+)\s*(?::(?!:)|=(?!=))\s*/;
/** `least: 10`, `least = 10`; the name is '' without one. */
interface Argument {
  label: string;
  value: string;
}
export const argumentOf = (text: string): Argument => {
  const [name = '', label = ''] = LABEL.exec(text) ?? [];
  return { label, value: text.slice(name.length) };
};
/** What stands in the brackets of a call. */
export const argumentsIn = kept<readonly Argument[]>((text) =>
  split(text).map(argumentOf)
);
/** The argument for a parameter, by its name or its place; '' without one. */
export function argumentFor(
  all: readonly Argument[],
  {
    index,
    name,
    names,
  }: { index: number; name: string; names: readonly string[] }
) {
  const own = all.find((a) => a.label === name) ?? all[index] ?? argumentOf('');
  return own.label !== name && names.includes(own.label) ? '' : own.value;
}

/** What a parameter is when a call does not give it: `int least = 10`,
 * `least: Int = 10`, `least \\ 10`; '' when it has to. */
export const defaultFor = (q: { code: Code; fn: Fn; name: string }) =>
  defaultIn(q.code, `${q.fn.index} ${q.name}`);
const defaultIn = once(({ statements, text }, key) => {
  const [index, name] = key.split(' ');
  const { at, end } = statements[Number(index)];
  const form = `(?<![\\w.])${name}(?:\\s?:\\s?[\\w.?]+)?\\s?(?:=|:|\\\\\\\\)\\s?([\\w.]+)\\s*[,)}\\]]`;
  const head = text.slice(at, end).replace(/\s+/g, ' ');
  return (/^\w+$/.test(name) && new RegExp(form).exec(head)?.[1]) || '';
});

/** They only write down what they get. */
export const LOGS = /^(?:\w+\.)*(?:_?s?[lL]og|\w*[lL]ogger|warn!?)\b/;

/** Its block runs straight on, once. */
export const PLAIN =
  /^(?:try(?=\s*(?:\{\}|:))|(?:begin|do|with|using)\b)(?!.*\bwhile\b)/;
export const ARM = /^(?:catch|except|rescue|on\s+\w+)\b/;
export const AFTER_TRY = /^(?:catch|except|on|else|finally)\b/;

/** The error arms that see an error of statement `i`, inside statement `top`. */
export function armsOf(code: Code, i: number, top: number): number[] {
  const { statements } = code;
  const out: number[] = [];
  // `return` in a `finally` drops the error.
  const isArm = (n: number) =>
    ARM.test(statements[n].text) ||
    (/^(?:finally|ensure)\b/.test(statements[n].text) &&
      childrenOf(statements, n).some((c) =>
        /^return\b/.test(statements[c].text)
      ));
  let inner = i;
  for (const p of around(statements, i)) {
    if (/^(?:ruby|elixir)$/.test(code.syntax)) {
      const arms = childrenOf(statements, p).filter(isArm);
      // An arm sees no error of its own code.
      if (!arms.includes(inner)) out.push(...arms);
    }
    if (p <= top) break;
    for (
      let n = statements[p].last + 1;
      statements[n]?.parent === statements[p].parent &&
      AFTER_TRY.test(statements[n].text);
      n = statements[n].last + 1
    )
      if (isArm(n)) out.push(n);
    inner = p;
  }
  return out;
}
