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

/** `["status"]` after a name or a bracket. */
const KEY = /^[\p{L}\p{N}_)\]?!]\[.([\w-]{1,60}).\]$/u;

/** Only the names in a string's expressions; same length. */
function inside(text: string, syntax: Syntax): string {
  const form = INSIDE[syntax];
  if (!form) return ' '.repeat(text.length);
  let out = '';
  for (const m of text.matchAll(form)) {
    const found = (m[1] ?? m[2]).replace(/[;"'`]/g, ' ');
    // `{total:.2f}` has a format after the colon, `{q[:100]}` a slice.
    const code = found.includes('[') ? found : found.replace(/[:!].*$/, '');
    const isWhole = code.split('(').length === code.split(')').length;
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
  const parts = [...lexed.strings, ...textBlocks(file, lexed)].sort(
    (a, b) => a.at - b.at
  );
  const mark = MARKED[syntax];
  for (const { at, end } of parts) {
    const key = KEY.exec(text.slice(Math.max(0, at - 3), end + 2))?.[1];
    if (key) put(at - 2, `._${key.replace(/-/g, '_')}_ `);
    else if (mark?.test(code.slice(Math.max(0, at - 6), at)) ?? true)
      put(at, inside(text.slice(at, end), syntax));
  }
  out += code.slice(out.length);
  if (syntax === 'ruby')
    return out.replace(/(?<=[\w)\]])\[:(\w{1,60})\]/g, '._$1_');
  if (syntax === 'php')
    return out
      .replace(/<\?(?:php\b)?|\?>/g, (m) => m.replace(/./g, ';'))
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
const GOES_ON = /(?:[,&|=.]|(?<!\+)\+|[\s?]:|\belse)$/;
const STARTS_ON = /[.?:+{&|=]/;
const ENDS_BY_LINE: ReadonlySet<Syntax> = new Set(['go', 'kotlin', 'swift']);
const HEAD = /^(?:(?:else\s+)?if|for|while|guard)\b/;
/** `@Serializable` stands on the line above what it belongs to. */
const IS_NOTE = /^@(?:.*\)|[\w.:]*)$/;
const lineAt = (code: string, end: number) =>
  code.slice(code.lastIndexOf('\n', end) + 1, end + 1).trimStart();

/** Longest statement whose next line may belong to it. */
const MAX_LINE = 4_000;
const RUST_HEAD = /\b(?:if|while|for|match)\s[^{}]*$/;
const RUST_BLOCK = /\b(?:fn|impl|struct|enum|trait|mod)\s[^{}]*$/;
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
  if (inData && /[{,:=]$/.test(before)) return true;
  switch (syntax) {
    case 'go':
      return before === q.before;
    case 'rust':
      return (
        /[(,]$/.test(before) ||
        // `if n > MAX {`: a head takes no struct outside brackets.
        (!(isOuter && RUST_HEAD.test(before)) &&
          /\p{Lu}[\p{L}\p{N}_:]*$/u.test(before) &&
          !RUST_BLOCK.test(before))
      );
    case 'csharp':
      return (
        /\bnew(?:\s+[\w.<>,?[\] ]+)?\s*(?:\([^(){}]*\)|\[[^\]]*\])?$/.test(
          before
        ) || /\b(?:with|is)$/.test(before)
      );
    case 'java':
      return /[\](,=]$/.test(before);
    case 'dart':
      return (
        /(?:[(,:=[?]|=>|\breturn)$/.test(before) ||
        // `<String>{}`, but not `extends State<Page> {`.
        (before.endsWith('>') && before === q.before)
      );
    default:
      return false;
  }
}

/** Longest statement head looked at to tell what a brace opens. */
const MAX_HEAD = 400;

/** `case Long:`, `case Long ->`, `default:`: what follows belongs to it. */
const LABEL = /^(?:case|default)\b/;

/** What its block holds are arms with commas between them. */
const ARMS: Partial<Record<Syntax, RegExp>> = {
  rust: /\bmatch\b/,
  php: /\bmatch\b/,
  csharp: /\bswitch\s*$/,
  dart: /[^\s;{}]\s*\bswitch\s*\([^()]*\)\s*$/,
};
function byBraces(code: string, syntax: Syntax): Statement[] {
  const out: Read[] = [];
  const byLine = ENDS_BY_LINE.has(syntax);
  /** The blocks around, with the statement each one is part of. */
  const around: {
    now: number;
    open: string[];
    parent: number;
    arms: boolean;
  }[] = [];
  let now = -1;
  let from = 0;
  let open: string[] = [];
  let parent = -1;
  /** Its statements are the arms of a `match`, with commas between them. */
  let arms = false;
  const labels = new Set<number>();
  let last = -1;
  const close = (end: number) => {
    if (now >= 0) {
      out[now].parts.push(code.slice(from, end));
      out[now].end = end;
    }
    now = -1;
  };
  for (let i = nextSign(code, 0); i < code.length; i++) {
    const c = code[i];
    if (c === '\n') {
      if (now < 0) continue;
      const next = nextSign(code, i);
      if (byLine && open.length === 0) {
        // The lines of a longer one were read again and again.
        const own = code.slice(
          Math.max(out[now].at, last - MAX_LINE),
          last + 1
        );
        const goesOn =
          GOES_ON.test(own.slice(-5)) ||
          // `if (…)`, with what it does on the next line; `guard …`, `else {`
          (HEAD.test(own) &&
            (closing(own, own.indexOf('(')) === own.length - 1 ||
              code.startsWith('else', next))) ||
          IS_NOTE.test(lineAt(code, last)) ||
          STARTS_ON.test(code[next] ?? '');
        if (!goesOn) close(i);
      }
      i = next - 1;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') continue;
    if (now < 0 && c !== '}' && c !== ';') {
      if (labels.has(parent) && LABEL.test(code.slice(i, i + 8)))
        parent = out[parent].parent;
      now = out.length;
      from = i;
      out.push({
        text: '',
        parts: [],
        at: i,
        end: i,
        parent,
        last: now,
      });
    }
    if ('(['.includes(c)) open.push(c);
    else if (')]'.includes(c)) open.pop();
    else if (c === '{') {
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
        around.push({ now, open, parent, arms });
        arms = !!ARMS[syntax]?.test(
          out[now].parts.slice(-3).join('').slice(-MAX_HEAD)
        );
        parent = now;
        now = -1;
        open = [];
      }
    } else if (c === '}') {
      if (open.includes('{')) while (open.pop() !== '{');
      else {
        close(i);
        const outer = around.pop();
        if (!outer) continue;
        ({ now, open, parent, arms } = outer);
        out[now].parts.push('{}');
        from = i + 1;
        const next = nextSign(code, i + 1);
        const isSameLine = !code.slice(i + 1, next).includes('\n');
        const goesOn =
          /[.,)\];:?&|=!]/.test(code[next] ?? '') ||
          (isSameLine && code[next] === '(');
        if (open.length === 0 && !goesOn) close(i + 1);
      }
    } else if (open.length === 0) {
      // Go has a `;` only in heads: `if err := check(q); err != nil`.
      if (c === ';' ? syntax !== 'go' : c === ',' && arms) close(i);
      else if (
        (c === ':'
          ? !/:|=/.test(code[i - 1] + code[i + 1])
          : c === '>' && code[i - 1] === '-') &&
        now >= 0 &&
        LABEL.test(code.slice(from, from + 8))
      ) {
        labels.add(now);
        parent = now;
        close(i + 1);
      }
    }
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
      .replace(/\s{9,}/g, ' '.repeat(8));
  return out;
}

/** Parts of the function or block above them, at the same depth. */
const CLAUSE = /^(?:(?:rescue|ensure)\b|catch$)/;
const OPENS_BLOCK =
  /(?:->|\bdo(?:\s*\|[^|]*\|)?|[\w)]\s*(?<!\breturn\s)\{(?:\s*\|[^|]*\|)?)$/;
const RUBY_GOES_ON = /(?:[,+=]|&&|\|\||<<|<-|\|>|\b(?:and|or|not))$/;
const RUBY_STARTS_ON = /^(?:&?\.|\|[|>]|&&|<>)/;

function byIndent(code: string, isPython: boolean): Statement[] {
  const out: Read[] = [];
  /** The statements around, by depth. */
  const around: { depth: number; index: number }[] = [];
  let now = -1;
  let open = 0;
  let start = 0;
  const lines = code.split('\n');
  const finish = (end: number) => {
    out[now].end = end;
    now = -1;
  };
  for (const [n, line] of lines.entries()) {
    const at = start;
    start += line.length + 1;
    const own = line.trim();
    const depth = line.length - line.trimStart().length;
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
      if (text === '' || (now < 0 && /^(?:end\b|\})[\s).,]*$/.test(text)))
        continue;
      if (now < 0) {
        while (around.length > 0 && around.at(-1)!.depth >= depth) {
          if (around.at(-1)!.depth === depth && CLAUSE.test(text)) break;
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
      // The brackets around a block in an argument count no longer.
      if (!isPython && OPENS_BLOCK.test(text)) open = 0;
      const next = lines[n + 1]?.trimStart() ?? '';
      const goesOn =
        open > 0 ||
        text.endsWith('\\') ||
        (!isPython && (RUBY_GOES_ON.test(text) || RUBY_STARTS_ON.test(next)));
      if (!goesOn) finish(offset + text.length);
    }
  }
  return finished(out, ' ');
}

/** Splits at the commas outside brackets. */
export function split(text: string, sign = ','): string[] {
  if (!text.includes(sign)) return [text.trim()];
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === sign[0] && text.startsWith(sign, i)) {
      out.push(text.slice(from, i));
      from = i + sign.length;
    }
  }
  out.push(text.slice(from));
  return out.map((p) => p.trim());
}

/** Where the bracket at `open` closes, or the end. */
export function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && --depth === 0) return i;
  }
  return text.length;
}

const NAME = `[\\p{L}_][${L}]*[?!]?`;
const DEF: Partial<Record<Syntax, RegExp>> = {
  python: new RegExp(`^(?:async\\s+)?def\\s+(${NAME})`, 'u'),
  ruby: new RegExp(`^(?:\\w+\\s+)?def\\s+(?:self\\.)?(${NAME})`, 'u'),
  elixir: new RegExp(`^defp?\\s+(${NAME})`, 'u'),
  go: new RegExp(`^func\\s*(?:\\([^()]*\\)\\s*)?(${NAME})`, 'u'),
  rust: new RegExp(`\\bfn\\s+(${NAME})`, 'u'),
  swift: new RegExp(`(?<![${L}.])(?:func\\s+(${NAME})|init(?=[?(<]))`, 'u'),
  // `fun <T> List<T>.ask(`
  kotlin: new RegExp(`\\bfun\\s(?:[^()]*[\\s.])?(${NAME})\\s*(?=\\()`, 'u'),
};
/** `Task<Answer> Ask(`, `static String ask(`, a constructor `Ask(`. */
const TYPED_DEF = new RegExp(
  `^(?:@[\\w.]+(?![\\w.])(?:\\((?:[^()]|\\([^()]*\\))*\\))?\\s*)*(?:[\\w<>\\[\\],.?@]+(?:\\([^()]*\\)[>?,\\[\\]]*)?\\s+|\\([^()]*\\)\\s+){0,12}(?:[\\w.]+\\.)?(${NAME})(?:<[^()]{0,200}>)?\\s*(?=\\()`,
  'u'
);
const NO_DEF =
  /^(?:return|case)\b|\b(?:(?:else)?if|for(?:each)?|while|switch|match|when|catch|try|using|lock|synchronized)$/;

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
        `^(?:\\*{0,2}|&|_\\s|\\p{Ll}\\w*\\s+(?=[\\p{L}_]\\w*\\s*:))*\\s*(${NAME})\\s*:?\\s*([\\s\\S]*)$`,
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
    m = TYPED_DEF.exec(head);
    // `record Answer(String status) {}` declares a type.
    if (m && (NO_DEF.test(m[0].trimEnd()) || /\b(?:class|record)\s/.test(m[0])))
      m = null;
    if (m) {
      const after = head.slice(
        closing(head, head.indexOf('(', m[0].length)) + 1
      );
      if (!/^(?!\s*\.)[^;=]*?(?:\{\}|=>)/.test(after)) m = null;
    }
  }
  if (!m) return null;
  const open = head.indexOf('(', m.index + m[0].length);
  const list = open < 0 ? '' : head.slice(open + 1, closing(head, open));
  // Dart: `String q, {int max = 3}`.
  const names = syntax === 'dart' ? list.replace(/[{}[\]]/g, ' ') : list;
  const params = split(names)
    .flatMap((p) => paramOf(p, !TYPE_FIRST.has(syntax)))
    .filter((p) => p.name !== 'self' && p.type !== 'self');
  return { name: m[1] ?? 'init', params };
}

/** Puts one more behind a name. */
export function addTo<T>(map: Map<string, T[]>, name: string, item: T) {
  const list = map.get(name);
  if (list) list.push(item);
  else map.set(name, [item]);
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
  const statements = isIndented
    ? byIndent(text, syntax === 'python')
    : byBraces(text, syntax);
  const heads = new Map<number, Fn>();
  const named = new Map<string, Fn[]>();
  for (const [index, s] of statements.entries()) {
    const header = headerOf(s.text, syntax);
    if (!header) continue;
    const fn = { ...header, index };
    heads.set(index, fn);
    addTo(named, fn.name, fn);
  }
  return { syntax, text, lexed: q.lexed, statements, heads, named };
}
const codes = new WeakMap<Lexed, Code | null>();
/** The same for a file whose words are read already, once for all who ask. */
export function codeIn({ file, lexed }: { file: string; lexed: Lexed }) {
  if (!codes.has(lexed))
    codes.set(lexed, codeOf({ file, text: lexed.uncommented, lexed }));
  return codes.get(lexed)!;
}
