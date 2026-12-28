/**
 * The statements of a file in a language that is not parsed, each with the
 * block it stands in, and the functions they belong to. Read from the lexer's
 * output with brackets, line ends and indentation only, so it takes any text
 * and never fails. Pure.
 */
import path from 'node:path';

import { type Lexed, textBlocks } from './lex';

const BY_EXTENSION = {
  '.py': 'python',
  '.rb': 'ruby',
  '.ex': 'elixir',
  '.exs': 'elixir',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.cs': 'csharp',
  '.php': 'php',
  '.swift': 'swift',
  '.dart': 'dart',
} as const;
type Extension = keyof typeof BY_EXTENSION;
export type Syntax = (typeof BY_EXTENSION)[Extension];

export interface Statement {
  /** Its own code; a block in it is left as `{}`. */
  text: string;
  at: number;
  /** Where it ends, with its blocks. */
  end: number;
  /** The statement whose block it stands in, or -1. */
  parent: number;
  /** The last statement inside it, or itself. */
  last: number;
}
export interface Param {
  name: string;
  type: string;
}
export interface Fn {
  name: string;
  params: Param[];
  /** Its header among the statements. */
  index: number;
}
export interface Code {
  syntax: Syntax;
  /** See `readable`. */
  text: string;
  lexed: Lexed;
  statements: Statement[];
  /** The functions by the statement of their header, and by their name. */
  heads: ReadonlyMap<number, Fn>;
  named: ReadonlyMap<string, readonly Fn[]>;
}

const L = '\\p{L}\\p{N}_';

/** The expressions inside a string: `{q}`, `#{q}`, `${q}`, `\(q)`. */
const INSIDE: Partial<Record<Syntax, RegExp>> = {
  python: /\{([^{}\n]{1,200})\}/g,
  csharp: /\{([^{}\n]{1,200})\}/g,
  rust: new RegExp(`\\{([${L}]{1,80})[}:]`, 'gu'),
  ruby: /#\{([^{}\n]{1,200})\}/g,
  elixir: /#\{([^{}\n]{1,200})\}/g,
  kotlin: new RegExp(`\\$\\{([^{}\\n]{1,200})\\}|\\$([${L}]{1,80})`, 'gu'),
  dart: new RegExp(`\\$\\{([^{}\\n]{1,200})\\}|\\$([${L}]{1,80})`, 'gu'),
  php: new RegExp(`\\{(\\$[^{}\\n]{1,200})\\}|(\\$[${L}]{1,80})`, 'gu'),
  swift: /\\\(([^()\n]{1,200})\)/g,
};
/** A string of these two has expressions only with a mark before it. */
const MARKED: Partial<Record<Syntax, RegExp>> = {
  python: /[fF][rR]?["']{1,3}$/,
  csharp: /\$@?"{1,3}$/,
};

/** Only the names in a string's expressions; same length. */
function inside(text: string, syntax: Syntax): string {
  const form = INSIDE[syntax];
  if (!form) return ' '.repeat(text.length);
  let out = '';
  for (const m of text.matchAll(form)) {
    const found = (m[1] ?? m[2]).replace(/[;"'`]/g, ' ');
    // `{total:.2f}` has a format after the colon, `{q[:100]}` a slice.
    const code = found.includes('[') ? found : found.replace(/[:!].*$/, '');
    const isWhole =
      code.split('(').length === code.split(')').length &&
      code.split('[').length === code.split(']').length;
    const at = m.index + m[0].indexOf(m[1] ?? m[2]);
    if (isWhole) out += ' '.repeat(at - out.length) + code;
  }
  return out + ' '.repeat(text.length - out.length);
}

/** The code of a file, at the same length: comments and strings are blank, but
 * the expressions inside a string stay, `a["b"]` reads `a._b_`, and PHP's
 * `$a->b` reads `$a .b`. */
function readable(q: {
  file: string;
  text: string;
  lexed: Lexed;
  syntax: Syntax;
}): string {
  const { file, text, lexed, syntax } = q;
  const { code } = lexed;
  let out = '';
  const put = (at: number, by: string) => {
    if (at >= out.length) out += code.slice(out.length, at) + by;
  };
  const parts = [
    ...lexed.strings.map(({ at, end }) => ({ at, end, isBlock: false })),
    ...textBlocks(file, lexed).map((b) => ({ ...b, isBlock: true })),
  ].sort((a, b) => a.at - b.at);
  for (const { at, end, isBlock } of parts) {
    if (isBlock) {
      put(at, inside(text.slice(at, end), syntax).replace(/\n/g, ' '));
      continue;
    }
    const word = text.slice(at, end);
    const isKey =
      code[at - 2] === '[' &&
      code[end + 1] === ']' &&
      /[\p{L}\p{N}_)\]?!]/u.test(code[at - 3] ?? ' ') &&
      /^[\w-]{1,60}$/.test(word);
    if (isKey) {
      if (at - 2 >= out.length) put(at - 2, `._${word.replace(/-/g, '_')}_ `);
      continue;
    }
    const mark = MARKED[syntax];
    if (mark && !mark.test(code.slice(Math.max(0, at - 6), at))) continue;
    put(at, inside(word, syntax));
  }
  out += code.slice(out.length);
  if (syntax === 'ruby')
    return out.replace(/(?<=[\w)\]])\[:(\w{1,60})\]/g, '._$1_');
  if (syntax === 'php')
    return out
      .replace(/<\?(?:php\b|=)?|\?>/g, (m) => m.replace(/./g, ';'))
      .replace(/\??->/g, (m) => '.'.padStart(m.length));
  return out;
}

const NEXT = /\S/g;
/** The next sign from `at` on, or the end. */
function nextSign(code: string, at: number): number {
  NEXT.lastIndex = at;
  return NEXT.exec(code)?.index ?? code.length;
}

/** The line ends a statement, unless one of these comes last or next. */
const GOES_ON = /(?:[,+*/%&|^=(.[?]|[^-]-|\s[<>]|\b(?:else|in|return|and|or))$/;
const STARTS_ON = /(?:\?*\.(?!\.)|\?:|\?\?|&&|\|\||[+*/%=:?{](?![+])|as\b|->)/y;
const ENDS_BY_LINE: ReadonlySet<Syntax> = new Set(['go', 'kotlin', 'swift']);
const HEAD = /(?:for|if|switch|else|while|guard|select)\b/y;
const at = (regex: RegExp, text: string, from: number) => {
  regex.lastIndex = from;
  return regex.test(text);
};

const RUST_HEAD =
  /(?:^|[=>(,]\s*|\breturn\s+|\belse\s+|\bawait\s+)(?:if|while|for|match)\s[^{}]*$/;
/** Whether the `{` after `before` opens data, not a block of statements. */
function opensData(q: {
  syntax: Syntax;
  /** The code of the statement up to the brace. */
  before: string;
  /** Inside other data. */
  inData: boolean;
  /** Inside no bracket of the statement. */
  isOuter: boolean;
}): boolean {
  const { syntax, inData, isOuter } = q;
  const before = q.before.trimEnd();
  const sign = before.at(-1) ?? '';
  if (inData && /[{,:=]/.test(sign)) return true;
  switch (syntax) {
    case 'go':
      return (
        before === q.before &&
        /[\p{L}\p{N}_\]]$/u.test(before) &&
        !/\b(?:struct|interface|else|do|select)$/.test(before)
      );
    case 'rust':
      return (
        /[(,]$/.test(before) ||
        // `if n > MAX {`: a head takes no struct outside brackets.
        (!(isOuter && RUST_HEAD.test(before)) &&
          /(?:^|[^>\p{L}\p{N}_:])(?:\p{Ll}[\p{L}\p{N}_]*::)*\p{Lu}[\p{L}\p{N}_:]*(?:::<[^<>]*>)?$/u.test(
            before
          ) &&
          !/^(?:[\s\S]*[;}])?\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+|unsafe\s+)*(?:impl|struct|enum|trait|union|fn|mod|extern)\b/.test(
            before
          ))
      );
    case 'csharp':
      return (
        /\bnew(?:\s+[\w.<>,?[\] ]+)?\s*(?:\([^(){}]*\)|\[[^\]]*\])?$/.test(
          before
        ) || /(?:[(,]|\bwith|\bis|\bnot|[^=!<>]=)$/.test(before)
      );
    case 'java':
      return /[\](,=]$/.test(before);
    case 'dart':
      return /(?:[(,:=[?>]|\breturn)$/.test(before) && !/\)\s*=>$/.test(before);
    case 'php':
      return /\s\.$/.test(before);
    default:
      return false;
  }
}

/** Longest statement head looked at to tell what a brace opens. */
const MAX_HEAD = 400;

function byBraces(code: string, syntax: Syntax): Statement[] {
  const out: Read[] = [];
  const byLine = ENDS_BY_LINE.has(syntax);
  /** The blocks around, with the statement each one is part of. */
  const around: {
    now: number;
    open: string[];
    parent: number;
    arms: boolean;
    group: number;
  }[] = [];
  let now = -1;
  let from = 0;
  let open: string[] = [];
  let parent = -1;
  /** Its statements are the arms of a `match`, with commas between them. */
  let arms = false;
  /** Where the first `(…)` of the statement closed. */
  let group = -1;
  let last = -1;
  const close = (end: number) => {
    if (now >= 0) {
      out[now].parts.push(code.slice(from, end));
      out[now].end = end;
    }
    now = -1;
    open = [];
  };
  for (let i = nextSign(code, 0); i < code.length; i++) {
    const c = code[i];
    if (c === '\n') {
      if (now < 0) continue;
      const next = nextSign(code, i);
      if (byLine && open.length === 0) {
        const line = code.slice(Math.max(out[now].at, last - 8), last + 1);
        const isHead =
          syntax === 'kotlin' && group === last && at(HEAD, code, out[now].at);
        const goesOn =
          (GOES_ON.test(line) && !/\+\+$|\*$/.test(line)) ||
          (arms && line.endsWith('->')) ||
          isHead ||
          (syntax === 'kotlin' && code[out[now].at] === '@') ||
          (syntax === 'swift' && code[out[now].at] === '@') ||
          (syntax !== 'go' && at(STARTS_ON, code, next)) ||
          (syntax === 'swift' &&
            code.startsWith('guard', out[now].at) &&
            code.startsWith('else', next));
        if (!goesOn) close(i);
      }
      i = next - 1;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') continue;
    if (now < 0 && c !== '}' && c !== ';') {
      now = out.length;
      from = i;
      group = -1;
      out.push({
        text: '',
        parts: [],
        at: i,
        end: i,
        parent,
        last: now,
      });
    }
    if (c === '(' || c === '[') open.push(c);
    else if (c === ')' || c === ']') {
      const top = open.at(-1);
      if (top === '(' || top === '[') open.pop();
      if (open.length === 0 && group < 0) group = i;
    } else if (c === '{') {
      const before = code.slice(Math.max(from, i - MAX_HEAD), i);
      if (
        opensData({
          syntax,
          before,
          inData: open.at(-1) === '{',
          isOuter: open.length === 0,
        })
      )
        open.push(c);
      else {
        out[now].parts.push(code.slice(from, i));
        around.push({ now, open, parent, arms, group });
        const text = out[now].parts.join('');
        arms =
          !/^(?:go|swift)$/.test(syntax) &&
          /(?<![\p{L}\p{N}_])(?:match|switch|when)(?![\p{L}\p{N}_])/u.test(
            text.slice(-MAX_HEAD)
          );
        parent = now;
        now = -1;
        open = [];
        from = i + 1;
      }
    } else if (c === '}') {
      if (open.includes('{')) while (open.pop() !== '{');
      else {
        close(i);
        const outer = around.pop();
        if (!outer) continue;
        ({ now, open, parent, arms, group } = outer);
        out[now].parts.push('{}');
        from = i + 1;
        last = i;
        const next = nextSign(code, i + 1);
        const isSameLine = !code.slice(i + 1, next).includes('\n');
        const isNear = !byLine || isSameLine;
        const goesOn =
          (isNear && /[.,)\];:?&|=!]/.test(code[next] ?? '')) ||
          (isSameLine && code[next] === '(') ||
          at(/\?*\.(?!\.)|\?:|\?\?/y, code, next) ||
          (isNear && /[<>]$/.test(code[next] ?? ''));
        if (open.length === 0 && !goesOn) close(i + 1);
        continue;
      }
    } else if (c === ';' && open.length === 0) {
      if (syntax !== 'go' || now < 0 || !at(HEAD, code, out[now].at)) close(i);
    } else if (c === ',' && open.length === 0 && arms) close(i);
    last = i;
  }
  close(code.length);
  return finished(out, '');
}

type Read = Statement & { parts: string[] };
/** Puts the text of each together, and tells how far its blocks go. */
function finished(out: Read[], sign: string): Statement[] {
  for (let i = out.length - 1; i > 0; i--) {
    const p = out[i].parent;
    if (p < 0) continue;
    out[p].last = Math.max(out[p].last, out[i].last);
    out[p].end = Math.max(out[p].end, out[i].end);
  }
  // A blank string or comment of 100 KB would slow down every later search.
  for (const s of out)
    s.text = s.parts
      .join(sign)
      .trim()
      .replace(/\s{9,}/g, (all) => (all.includes('\n') ? '\n' : ' ').padEnd(8));
  return out;
}

const DEFINES =
  /^(?:(?:async|private|public|protected)\s+)*(?:def|defp|defmacro)\b/;
/** Parts of the function or block above them, at the same depth. */
const CLAUSE = /^(?:rescue|ensure|else|after|catch)\b/;
const OPENS_BLOCK =
  /(?:->|\bdo|\bdo\s*\|[^|]*\||(?:^|[\w)]\s*)\{(?:\s*\|[^|]*\|)?)$/;
const RUBY_GOES_ON = /(?:[,+=\\]|&&|\|\||<<|<-|\|>|\b(?:and|or|not))$/;
const RUBY_STARTS_ON = /^(?:\.(?!\.)|&\.|\|>|&&|\|\||(?:and|or)\b|<>)/;

function byIndent(code: string, syntax: Syntax): Statement[] {
  const out: Read[] = [];
  /** The statements around, by depth. */
  const around: { depth: number; index: number }[] = [];
  /** Brackets still open around a block of statements in an argument. */
  const paused: { open: number; depth: number }[] = [];
  let now = -1;
  let open = 0;
  let start = 0;
  const lines = code.split('\n');
  const finish = (end: number) => {
    if (now >= 0) out[now].end = end;
    now = -1;
  };
  for (const [n, line] of lines.entries()) {
    const at = start;
    start += line.length + 1;
    const own = line.trim();
    if (own === '') continue;
    const depth = line.length - line.trimStart().length;
    const isEnd = syntax !== 'python' && /^(?:end\b|\})/.test(own);
    if (
      isEnd &&
      open === 0 &&
      paused.length > 0 &&
      depth <= paused.at(-1)!.depth
    )
      open = paused.pop()!.open;
    let from = 0;
    /** Reads the brackets of the line; cuts it at a `;`. */
    for (let i = 0; i <= own.length; i++) {
      const c = own[i];
      const ends = i === own.length;
      if (c === '(' || c === '[' || c === '{') open++;
      else if (c === ')' || c === ']' || c === '}')
        open = Math.max(0, open - 1);
      if (!ends && (c !== ';' || open > 0)) continue;
      const text = own.slice(from, i).trim();
      const offset = at + depth + from;
      from = i + 1;
      if (
        text === '' ||
        (isEnd && now < 0 && /^(?:end\b|\})[\s).,]*$/.test(text))
      )
        continue;
      if (now < 0) {
        while (around.length > 0 && around.at(-1)!.depth >= depth) {
          const top = around.at(-1)!;
          const head = out[top.index].parts.join(' ');
          if (
            top.depth === depth &&
            CLAUSE.test(text) &&
            (DEFINES.test(head) || /\bdo(?:\s*\|[^|]*\|)?$/.test(head))
          )
            break;
          around.pop();
        }
        now = out.length;
        out.push({
          text: '',
          parts: [],
          at: offset,
          end: offset,
          parent: around.at(-1)?.index ?? -1,
          last: now,
        });
        around.push({ depth, index: now });
      }
      out[now].parts.push(text);
      if (!ends) {
        finish(offset + text.length);
        continue;
      }
      const isBlock = syntax !== 'python' && OPENS_BLOCK.test(text);
      const isData = /(?:[=(,:[{]|=>)\s*\{$/.test(text) || text === '{';
      if (isBlock && !isData) {
        if (text.endsWith('|') || text.endsWith('{'))
          open = Math.max(
            0,
            open - (/\{(?:\s*\|[^|]*\|)?$/.test(text) ? 1 : 0)
          );
        paused.push({ open, depth });
        open = 0;
        finish(offset + text.length);
        continue;
      }
      const next = lines[n + 1]?.trimStart() ?? '';
      const goesOn =
        open > 0 ||
        text.endsWith('\\') ||
        (syntax !== 'python' &&
          (RUBY_GOES_ON.test(text) || RUBY_STARTS_ON.test(next)));
      if (!goesOn) finish(offset + text.length);
    }
  }
  finish(code.length);
  return finished(out, ' ');
}

/** Splits at the commas outside brackets. */
export function split(text: string, sign = ','): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && text.startsWith(sign, i)) {
      out.push(text.slice(from, i));
      from = i + sign.length;
    }
  }
  out.push(text.slice(from));
  return out.map((p) => p.trim()).filter((p) => p !== '');
}

/** Where the bracket at `open` closes, or the end. */
export function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i]) && --depth === 0) return i;
  }
  return text.length;
}

const NAME = `[\\p{L}_][${L}]*[?!]?`;
const DEF: Partial<Record<Syntax, RegExp>> = {
  python: new RegExp(`^(?:async\\s+)?def\\s+(${NAME})`, 'u'),
  ruby: new RegExp(
    `^(?:(?:private|public|protected|memoize|private_class_method)\\s+)?def\\s+(?:self\\.)?(${NAME})`,
    'u'
  ),
  elixir: new RegExp(`^defp?\\s+(${NAME})`, 'u'),
  go: new RegExp(`^func\\s*(?:\\([^()]*\\)\\s*)?(${NAME})`, 'u'),
  rust: new RegExp(`(?<![${L}])fn\\s+(${NAME})`, 'u'),
  swift: new RegExp(`(?<![${L}.])(?:func\\s+(${NAME})|init(?=[?(<]))`, 'u'),
  kotlin: new RegExp(
    `(?<![${L}.])fun\\s+(?:<[^()]*?>\\s*)?(?:[\\w.<>?, ]+\\.)?(${NAME})\\s*(?=\\()`,
    'u'
  ),
  php: new RegExp(`(?<![${L}])function\\s+&?\\s*(${NAME})`, 'u'),
};
/** `Task<Answer> Ask(`, `static String ask(`, a constructor `Ask(`. */
const TYPED_DEF = new RegExp(
  `^(?:@[\\w.]+(?![\\w.])(?:\\((?:[^()]|\\([^()]*\\))*\\))?\\s*|\\[[^\\]]*\\]\\s*)*(?:[\\w<>\\[\\],.?]+(?:\\([^()]*\\)[>?\\[\\]]*)?\\s+|\\([^()]*\\)\\s+){0,12}(?:[\\w.]+\\.)?(${NAME})\\s*(?:<[^()]{0,200}>)?\\s*(?=\\()`,
  'u'
);
const NO_DEF =
  /^(?:@[\w.]+(?![\w.])(?:\((?:[^()]|\([^()]*\))*\))?\s*|\[[^\]]*\]\s*)*(?:return|throw|await|new|if|for|while|switch|catch|try|else|do|using|lock|foreach|synchronized|case|yield|var|on|assert|final\s+\w+\s*=)\b/;

/** `String q = ""` gives `q`; `q: str = ""` too. */
function paramOf(part: string, isNameFirst: boolean): Param[] {
  const bare = part
    .replace(/^(?:@[\w.]+(?:\([^()]*\))?\s*|#?\[[^\]]*\]\s*)+/, '')
    .replace(/^(?:(?:final|required)\s+)+/, '')
    .replace(/(?:\\\\|=)[\s\S]*$/, '')
    .replace(/\bthis\./, '')
    .trim();
  const m = isNameFirst
    ? new RegExp(
        `^(?:\\*{0,2}|&|mut\\s|vararg\\s|val\\s|var\\s|_\\s|\\p{Ll}\\w*\\s+(?=[\\p{L}_]\\w*\\s*:))*\\s*(${NAME})\\s*:?\\s*([\\s\\S]*)$`,
        'u'
      ).exec(bare)
    : new RegExp(`^([\\s\\S]*?)[$&.\\s]*(${NAME})$`, 'u').exec(bare);
  if (!m) return [];
  return isNameFirst
    ? [{ name: m[1], type: m[2] }]
    : [{ name: m[2], type: m[1].trim() }];
}

const TYPE_FIRST: ReadonlySet<Syntax> = new Set([
  'java',
  'csharp',
  'dart',
  'php',
]);
/** The function a statement starts, or null. */
function headerOf(text: string, syntax: Syntax): Omit<Fn, 'index'> | null {
  const head = text.slice(0, 4_000);
  const own = DEF[syntax];
  let m: RegExpExecArray | null;
  if (own) m = own.exec(head);
  else {
    m = NO_DEF.test(head) ? null : TYPED_DEF.exec(head);
    // `record Answer(String status) {}` declares a type.
    if (m && /\b(?:class|record|struct|interface|enum)\s/.test(m[0])) m = null;
    if (m) {
      const after = head.slice(
        closing(head, head.indexOf('(', m[0].length)) + 1
      );
      if (!/^[^;=]*?(?:\{\}|=>)/.test(after)) m = null;
    }
  }
  if (!m) return null;
  const open = head.indexOf('(', m.index + m[0].length);
  const list = open < 0 ? '' : head.slice(open + 1, closing(head, open));
  // Dart: `String q, {int max = 3}`.
  const names = syntax === 'dart' ? list.replace(/[{}[\]]/g, ' ') : list;
  const params = split(names)
    .flatMap((p) => paramOf(p, !TYPE_FIRST.has(syntax)))
    .filter((p) => !['self', 'this'].includes(p.name));
  return { name: m[1] ?? 'init', params };
}

/** Reads a file; null for a language with other rules, such as Scala. */
export function codeOf(q: {
  file: string;
  text: string;
  lexed: Lexed;
}): Code | null {
  const syntax =
    BY_EXTENSION[path.posix.extname(q.file).toLowerCase() as Extension];
  if (!syntax) return null;
  const text = readable({ ...q, syntax });
  const isIndented = ['python', 'ruby', 'elixir'].includes(syntax);
  const statements = (isIndented ? byIndent : byBraces)(text, syntax);
  const heads = new Map<number, Fn>();
  const named = new Map<string, Fn[]>();
  for (const [index, s] of statements.entries()) {
    const header = headerOf(s.text, syntax);
    if (!header) continue;
    const fn = { ...header, index };
    heads.set(index, fn);
    const same = named.get(fn.name);
    if (same) same.push(fn);
    else named.set(fn.name, [fn]);
  }
  return { syntax, text, lexed: q.lexed, statements, heads, named };
}
