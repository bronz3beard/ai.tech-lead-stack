/**
 * Names, calls and conditions in one statement of a language that is not
 * parsed. Pure.
 */
import {
  closing,
  type Code,
  split,
  type Statement,
  type Syntax,
} from './language-statements';

const L = '\\p{L}\\p{N}_';
const NAME = `[\\p{L}_][${L}]*`;
const PATH = new RegExp(
  `(?<![${L}]|::|(?<!\\.)\\.\\s{0,8})${NAME}(?:\\s{0,2}[?!]?\\.${NAME})*`,
  'gu'
);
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
  /^(?:nil|empty|blank|present|strip|chomp|to_s|len|chars|codePoints|length|Length|size|bytesize|count|Count|HasValue|is_a|kind_of)$/;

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
    if (/^[fFrRbBuU]{1,2}$/.test(m[0]) && /^["']/.test(next)) continue;
    const isCalled = /^[!?]?\s*(?:::)?(?:<[^()]*>)?\(/.test(next);
    const all = parts.length;
    while (parts.length > 1 && IS_ABOUT.test(parts.at(-1)!)) parts.pop();
    if (parts.length < all) {
      // `q.strip.length`: about `q`.
    } else if (isCalled && (all === 1 || !/^\(\s*\)/.test(next))) parts.pop();
    else if (all === 1 && /^\s*(?:=(?![=~>])|:(?![:=]))/.test(next)) {
      const before = text.slice(Math.max(0, m.index - 40), m.index).trimEnd();
      if (before === '' || /[(,{[<|]$/.test(before)) continue;
    }
    if (parts.length > 0 && !WORDS.has(parts[0])) out.push(parts.join('.'));
  }
  return out;
}
export const rootOf = (name: string) => name.split('.', 1)[0];

export const wordsIn = (text: string): readonly string[] =>
  text.match(/[\p{L}_]\w*/gu) ?? [];
const words = new WeakMap<Statement, Set<string>>();
/** Every word of a statement: a quick test before it is read. */
export function wordsOf(s: Statement): ReadonlySet<string> {
  let known = words.get(s);
  if (!known) words.set(s, (known = new Set(wordsIn(s.text))));
  return known;
}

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
    'return in and or not await function fn func fun using lock guard try val ' +
    'var let'
  ).split(' ')
);

const found = new WeakMap<Code, Map<string, Call[]>>();
/** Every call with brackets, inner ones first. */
export function callsIn(text: string, code: Code): Call[] {
  let known = found.get(code);
  if (!known) found.set(code, (known = new Map()));
  const before = known.get(text);
  if (before) return before;
  const out = readCalls(text);
  known.set(text, out);
  return out;
}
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
      while (end > 0 && /\s/.test(text[end - 1])) end--;
      let type = '';
      if (text[end - 1] === '>' && text[i] === '(') {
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
      if (/[?!]/.test(text[from - 1] ?? '') && text[i] === '(') from--;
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
        if (/[)\]}?]/.test(text[at - 1] ?? '')) {
          if (text[at - 1] === '?') at--;
          const start = starts.get(at - 1);
          if (start === undefined) break;
          from = start;
          continue;
        }
        if (!isWord(text[at - 1])) break;
        while (isWord(text[at - 1])) at--;
        from = at;
      }
      // `a["b"](`: a bracket right before this one.
      if (name === '' && text[i] !== '{' && /[)\]]/.test(text[end - 1] ?? ''))
        from = starts.get(end - 1) ?? from;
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
  names: string[];
  /** It adds to what was there: `+=`, `x.y = `. */
  adds: boolean;
  right: string;
}
/** The first `=` of a statement outside brackets, or null. */
export function assignmentIn(text: string): Assignment | null {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    if (depth > 0 || !(c === '=' || c === '<')) continue;
    const isArrow =
      text.startsWith('<-', i) && !/[\w)]/.test(text[i + 2] ?? '');
    // Ruby: `history << message`
    if (/^<<\s/.test(text.slice(i, i + 3)))
      return {
        names: targetsIn(text.slice(0, i)),
        adds: true,
        right: text.slice(i + 2),
      };
    if (c === '<' && !isArrow) continue;
    if (c === '=' && /[=~>]/.test(text[i + 1] ?? '')) {
      i++;
      continue;
    }
    if (c === '=' && /[=!<>]/.test(text[i - 1] ?? '')) continue;
    let left = text.slice(0, i);
    const op = /(?:[+\-*/%|&^.]|\?\?|\|\||&&|<>|<<|>>)$/.exec(left);
    left = left.replace(/:$/, '');
    const names = targetsIn(left);
    return {
      names,
      adds:
        !!op ||
        names.some((n) => /^(?!self\.|this\.).*\./.test(n)) ||
        /^[^:]*\]\s*$/.test(left),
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
    // Python: `if more: q = load(q)`
    .replace(
      /^(?:if|elif|else|while|for)\b(?!\s+(?:let|var)\b).*:\s*(?=\S)/,
      ''
    )
    .replace(
      /^[\s\S]*?\b(?:if|while|guard|for|with|match|when|switch)\b[\s(]*(?=\S)/,
      ''
    )
    .replace(/<[^=]{0,200}>/, ' ')
    .replace(
      /\b(?:let|var|val|const|final|mut|auto|late|try|await)\b(?=[?!]?\s*[\p{L}_({$@])/gu,
      ' '
    )
    .replace(/[$@]/g, ' ')
    .trim();
  // `{:ok, %{"status" => s}}`, `Some(x)`, `(data, _)`
  if (/[({[]/.test(left.replace(/\[[^[\]]*\]\s*$/, '')))
    return pathsIn(left.replace(/(?<![\w:]):\w+/g, ' ')).filter(
      (n) => /^[\p{Ll}_]/u.test(n) && n !== '_'
    );
  return split(left)
    .map((part) =>
      part.replace(/(?<!:):(?!:)[\s\S]*$/, '').replace(/\[[^[\]]*\]\s*$/, '')
    )
    .flatMap((part) => {
      const m = new RegExp(
        `(?<![${L}.])(${NAME}(?:\\s{0,2}\\.${NAME})*)[?!]?\\s*[+\\-*/%|&^.<>]*$`,
        'u'
      ).exec(part.trim());
      return m && m[1] !== '_' ? [m[1].replace(/\s+/g, '')] : [];
    });
}

/** The names a statement sets in another way: `for x in`, `&x`, `out x`. */
export function boundIn(text: string, syntax: Syntax): string[] {
  const head = text.slice(0, 2_000);
  // `for (final String x in`, `for k, v in`: the last word of each.
  const loop =
    /^(?:await\s+)?for(?:each)?\b([^;]*?)\s(?:in|:)\s/.exec(head)?.[1] ?? '';
  const forms = [
    /^foreach\s*\([\s\S]*?\bas\s+(?:\$?(\w+)\s*=>\s*)?&?\$?(\w+)/,
    /^(?:async\s+)?with\s[\s\S]*?\bas\s+(\w+)/,
    /\bout\s+(?:[\w<>?]+\s+)?(\w+)/,
    // Rust fills only what it gets as `&mut`.
    syntax === 'rust' ? /&mut\s+([\w.]+)/ : /(?<![&\w)]\s?)&([\w.]+)/,
  ];
  return forms
    .flatMap((form) => form.exec(head)?.slice(1) ?? [])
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
    const digits = /^(\d[\d_]*)(?:[lL]|usize)?$/.exec(word)?.[1];
    const size = digits ? Number(digits.replace(/_/g, '')) : sizeOf(word);
    return product * (size ?? NaN);
  }, 1);
const numbers = new WeakMap<Code, ReadonlyMap<string, number>>();
const SETS =
  /(?<!\w)(\w+)(?:\s*:\s*(?:\w+\[)?(?:[Uu]?[Ii]nt\d*|[iu]\d+|usize|Long)\]?|\s+u?int\d*)?\s*([-+*/%|&^?]*):?=(?![=>~])([^\n;,)}\]]*)|(?<!\w)@(\w+) +(\d\w*)(?=\s)/g;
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
/** A text with the numbers that this file gives to its names: `range(3)`. */
export const withNumbers = (text: string, code: Code): string =>
  text.replace(/\b[\p{L}_]\w*/gu, (name) =>
    String(numbersIn(code).get(name) || name)
  );

/** A block or a function in the text has a parameter of that name: `|q|`,
 * `q -> …`, `(q) => …`, `lambda q: …`, `func(q string)`, `{ q in`. */
export const rebinds = (text: string, name: string): boolean => {
  const it = `(?<![\\w.])${name}(?!\\w)`;
  const more = '(?:\\s*,\\s*\\w+)*';
  return new RegExp(
    `\\|[^|()]*${it}[^|()]*\\||${it}${more}\\)?\\s*(?:->|=>)|^${it}${more}\\s+in\\b|\\b(?:lambda|func)\\b[^:){]*${it}`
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
  ruby: /\bthen\b|;/,
  elixir: /,?\s{0,8}\bdo\b:?/,
};
/** They stop with an error, also in a release, when the test does not hold. */
const REQUIRES: Partial<Record<Syntax, RegExp>> = {
  kotlin: /^(?:require|check)$/,
  swift: /^precondition$/,
  rust: /^ensure!$/,
};

export function conditionOf(code: Code, i: number): Condition | null {
  const { statements, syntax } = code;
  const { text } = statements[i];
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
  const head = /^(if|unless|guard|while)\b\s*/.exec(text);
  if (!head) {
    const call = callsIn(text, code).find((c) => c.from === 0);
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
  tail = tail.replace(/\belse\b[\s\S]*$|\{\}/, '').trim();
  return {
    isIf: /^[iw]/.test(head[1]),
    test: parts.at(-1) ?? '',
    first: parts.slice(0, -1).join(';'),
    branch: tail === '' ? below : [tail, ...below],
  };
}

/** The statement leaves with an error. */
const RAISES =
  /^(?:raise|throw|rethrow|panic!?|(?:\w+::)?bail!|die|fatalError|abort|halt|exit|fail|(?:sys|os|System)\.[eE]xit|log\.(?:Fatal|Panic)\w*)(?!\w)|^\{:error|^(?:return\s+)?Err\(/;
/** Go: the last value that is given back is an error. */
const GIVES_ERROR =
  /^return\b(?:[\s\S]*,)?\s*(?:err\w*|(?:\w+\.)?Err[A-Z]\w*|\w*err(?:or)?s\.\w+\([\s\S]*|\w+\.Errorf\([\s\S]*|&?(?:\w+\.)?\w*Error\{[\s\S]*)$/;
export const raises = (text: string, { syntax }: Code) =>
  // Ruby: `raise TooLong if strict`
  !(syntax === 'ruby' && /[^\s=]\s(?:if|unless)\s/.test(text)) &&
  isRaised(text, syntax);
const isRaised = (text: string, syntax: Syntax) =>
  // Go: a `panic` may be recovered.
  (RAISES.test(text) && !(syntax === 'go' && /^panic/.test(text))) ||
  (syntax === 'go' && GIVES_ERROR.test(text)) ||
  (syntax === 'kotlin' && /^error\(/.test(text));

/** What stands between the parts of a condition. */
export const AND_OR = /&&|\|\||\band\b|\bor\b/;
/** They only write down what they get. */
export const LOGS =
  /^(?:\w*[lL]og(?:ger)?|_logger|slog|tracing|console|Log|fmt\.Print\w*|print\w*!?|e?println!?|puts|p(?!\s*:?=|\.)|warn!?|info!|error_log|debugPrint|NSLog|echo)\b/;

/** Its block runs straight on, once. */
export const PLAIN =
  /^(?:(?:async|await)\s+)?(?:try(?=\s*(?:\{\}|\(|:|do\b|$))|(?:begin|do|with|using|lock|unsafe)\b)(?!.*\bwhile\b)/;
export const ARM = /^(?:catch|except|rescue|on\s+\w+)\b/;
const BEGIN = /\bbegin$/;
const HAS_ARMS = /^(?:return\s+)?(?:try|do)\b|\bbegin$/;
const AFTER_TRY = /^(?:catch|except|rescue|on|else|finally|ensure)\b/;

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
      // `rescue` of the method itself, not of a `begin` in it.
      let isOwn = true;
      const arms = childrenOf(statements, p).filter((n) => {
        const { text } = statements[n];
        if (!AFTER_TRY.test(text)) isOwn = !BEGIN.test(text);
        return isOwn && isArm(n);
      });
      // An arm sees no error of its own code.
      if (!arms.includes(inner)) out.push(...arms);
    }
    if (p <= top) break;
    if (HAS_ARMS.test(statements[p].text))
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
