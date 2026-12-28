/**
 * A small lexer for the languages eval-harness does not parse: it finds
 * comments and strings, so a call or a host inside one is not taken for code.
 * A string without a multi-line delimiter ends at its line, and an opening
 * that is never closed opens nothing, so one stray quote never hides the rest
 * of a file. Pure.
 */
import path from 'node:path';

interface StringForm {
  open: string;
  close: string;
  multiline?: boolean;
  /** No backslash escapes. */
  raw?: boolean;
  /** The delimiter written twice is one of its characters. */
  doubled?: boolean;
}
interface Syntax {
  line: string[];
  block: [string, string][];
  strings: StringForm[];
  /** `#` starts a comment only after a space or separator (`${#x}`, `$#`). */
  spacedHash?: boolean;
  /** `#[` opens an attribute, not a comment. */
  hashAttributes?: boolean;
}

const quote = (q: string): StringForm => ({ open: q, close: q });
const triple = (q: string): StringForm => ({ ...quote(q), multiline: true });
const DOUBLE = [triple('"""'), quote('"')];
const BOTH = [...DOUBLE, triple("'''"), quote("'")];
const BACKTICK = { ...quote('`'), multiline: true, raw: true };
const C_COMMENTS = {
  line: ['//'],
  block: [['/*', '*/']] as [string, string][],
};
const C: Syntax = { ...C_COMMENTS, strings: BOTH };
const HASH: Syntax = { line: ['#'], block: [], strings: BOTH };
const SHELL: Syntax = { ...HASH, spacedHash: true };
const verbatim = (open: string): StringForm => ({
  ...triple('"'),
  open,
  raw: true,
  doubled: true,
});

const SYNTAX: Record<string, Syntax> = {
  '.py .r .jl .nim .ex .exs': HASH,
  '.rb': { ...HASH, block: [['\n=begin', '\n=end']] },
  '.sh .bash .zsh .pl .pm': SHELL,
  '.cs': {
    ...C,
    strings: [verbatim('@"'), verbatim('@$"'), ...BOTH],
  },
  '.ps1': { ...SHELL, block: [['<#', '#>']] },
  '.php': { ...C, line: ['//', '#'], hashAttributes: true },
  '.go': { ...C, strings: [...BOTH, BACKTICK] },
  '.rs': {
    ...C_COMMENTS,
    strings: [
      { open: 'r#"', close: '"#', multiline: true, raw: true },
      { open: 'r"', close: '"', raw: true },
      quote('"'),
    ],
  },
  '.vue .svelte': {
    ...C,
    strings: [...BOTH, BACKTICK],
    block: [...C.block, ['<!--', '-->']],
  },
  '.lua': {
    line: ['--'],
    block: [['--[[', ']]']],
    strings: [
      { open: '[[', close: ']]', multiline: true, raw: true },
      quote('"'),
      quote("'"),
    ],
  },
  '.hs': { line: ['--'], block: [['{-', '-}']], strings: [quote('"')] },
  '.ml .fs': { ...C, block: [['(*', '*)']], strings: DOUBLE },
  '.clj': { line: [';'], block: [], strings: [quote('"')] },
  '.erl': { line: ['%'], block: [], strings: [quote('"')] },
};
const BY_EXTENSION = new Map(
  Object.entries(SYNTAX).flatMap(([extensions, syntax]) =>
    extensions.split(' ').map((e) => [e, syntax] as const)
  )
);
const syntaxOf = (file: string) =>
  BY_EXTENSION.get(path.posix.extname(file).toLowerCase()) ?? C;
/** What starts a comment line in the language of `file`. */
export const commentMark = (file: string) => syntaxOf(file).line[0];

export interface Lexed {
  /** The source with comments and string contents blanked; same length. */
  code: string;
  /** The source with only comments blanked; same length. */
  uncommented: string;
  /** 1-based line of an offset. */
  lineAt: (at: number) => number;
  /** String literals in source order; `at` is where the content starts. */
  strings: { at: number; end: number; text: string }[];
}

const blank = (text: string) => text.replace(/[^\n]/g, ' ');
const hashStartsComment = (before: string | undefined) =>
  before === undefined || /[\s;,()[\]}]/.test(before);

/** Where the string opened at `from` ends (its closing delimiter), or null
 * when one that may span lines is never closed. */
function stringEnd({
  text,
  from,
  form,
}: {
  text: string;
  from: number;
  form: StringForm;
}): number | null {
  for (let i = from; i < text.length; i++) {
    if (text.startsWith(form.close, i)) {
      if (!form.doubled || !text.startsWith(form.close, i + 1)) return i;
      i++;
      continue;
    }
    if (text[i] === '\n' && !form.multiline) return i;
    if (text[i] === '\\' && !form.raw && text[i + 1] !== '\n') i++;
  }
  return form.multiline ? null : text.length;
}

export function lex({ file, text }: { file: string; text: string }): Lexed {
  const syntax = syntaxOf(file);
  const charLiterals = !syntax.strings.some((s) => s.open === "'");
  const strings: Lexed['strings'] = [];
  let code = '';
  let uncommented = '';
  let i = 0;
  /** Openings never closed from some point on; not searched for again. */
  const unclosed = new Set<string>();
  const take = (end: number, kind: 'code' | 'comment' | 'string') => {
    const part = text.slice(i, end);
    code += kind === 'code' ? part : blank(part);
    uncommented += kind === 'comment' ? blank(part) : part;
    i = end;
  };
  while (i < text.length) {
    const block = syntax.block.find(
      ([open]) =>
        !unclosed.has(open) &&
        (text.startsWith(open, i) ||
          // A `=begin` on the first line has no line break before it.
          (i === 0 && open[0] === '\n' && text.startsWith(open.slice(1))))
    );
    if (block) {
      const [open, close] = block;
      const end = text.indexOf(close, i + open.trimStart().length);
      if (end >= 0) take(end + close.length, 'comment');
      else unclosed.add(open);
      continue;
    }
    if (
      syntax.line.some(
        (m) =>
          text.startsWith(m, i) &&
          !(syntax.hashAttributes && text.startsWith('#[', i)) &&
          (!syntax.spacedHash || m !== '#' || hashStartsComment(text[i - 1]))
      )
    ) {
      const end = text.indexOf('\n', i);
      take(end < 0 ? text.length : end, 'comment');
      continue;
    }
    // `'"'` where `'` opens no string (Rust, F#): one character of code.
    const char =
      charLiterals && text[i] === "'"
        ? /^'(?:\\.|[^\\\n])'/.exec(text.slice(i, i + 4))
        : null;
    if (char) {
      take(i + char[0].length, 'string');
      continue;
    }
    const form = syntax.strings.find(
      (s) => !unclosed.has(s.open) && text.startsWith(s.open, i)
    );
    if (!form) {
      take(i + 1, 'code');
      continue;
    }
    const end = stringEnd({ text, from: i + form.open.length, form });
    if (end === null) {
      unclosed.add(form.open);
      continue;
    }
    take(i + form.open.length, 'code');
    strings.push({ at: i, end, text: text.slice(i, end) });
    take(end, 'string');
    if (text.startsWith(form.close, i)) take(i + form.close.length, 'code');
  }
  const breaks = [...text.matchAll(/\n/g)].map((m) => m.index);
  const lineAt = (at: number) => lowerBound(breaks, at) + 1;
  return { code, uncommented, lineAt, strings };
}

const TEXT_BLOCK: Record<string, RegExp> = {
  '.php': /<<<[ \t]*["']?(\w+)/,
  '.rb': /<<[~-]?["'`]?([A-Z]\w*)/,
};
/** Text blocks (`<<~EOT`, `<<<EOT`), which `lex` takes for code: from the end
 * of the opening line to the end of the closing word. */
export function textBlocks(file: string, { code, uncommented }: Lexed) {
  const opening = TEXT_BLOCK[path.posix.extname(file).toLowerCase()];
  const found: { at: number; end: number }[] = [];
  if (!opening) return found;
  const raw = uncommented.split('\n');
  const words = raw.map((line) => /^\s*(\w*)/.exec(line)![1]);
  const lastLine = new Map(words.map((word, i) => [word, i]));
  let at = 0;
  let open: { label: string; at: number } | null = null;
  for (const [i, line] of code.split('\n').entries()) {
    const end = at + line.length;
    if (open && words[i] === open.label) {
      const { label } = open;
      const close = at + raw[i].indexOf(label) + label.length;
      found.push({ at: open.at, end: close });
      open = null;
    } else if (!open && line.includes('<<')) {
      const label = opening.exec(raw[i])?.[1];
      // One that never ends was something else.
      if (label && lastLine.get(label)! > i) open = { label, at: end };
    }
    at = end + 1;
  }
  return found;
}

/** The first index of a sorted list whose value is not below `at`. */
export function lowerBound(sorted: readonly number[], at: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < at) low = mid + 1;
    else high = mid;
  }
  return low;
}
