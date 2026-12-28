/**
 * What happens around one model call in a language that is not parsed: are
 * tools and a fixed shape asked for at once? `present` needs a listed proof,
 * `absent` needs that nothing in reach looks like the check, everything else is
 * `unknown`, with the place to open. Pure.
 */
import {
  assignmentIn,
  boundIn,
  callsIn,
  pathsIn,
  rootOf,
} from './language-expressions';
import {
  asksForTools,
  type Options,
  optionsOf,
  shapeOf,
} from './language-options';
import { closing, type Code, codeOf, type Fn } from './language-statements';
import { lex, type Lexed } from './lex';

export type FlowCheck =
  'CL-TYPE' | 'LR7-context-budget' | 'LR7-retry' | 'LR7-schema-tools';
export interface FlowAnswer {
  state: 'present' | 'absent' | 'unknown';
  /** `file:line` of what shows it, or what to open: a place or a file. */
  evidence: string;
}
export type Flow = Partial<Record<FlowCheck, FlowAnswer>>;
export interface SourceFile {
  file: string;
  text: string;
  lexed?: Lexed;
}
export interface FlowQuery {
  source: SourceFile;
  /** Line and name of the call, as its touchpoint gives them. */
  line: number;
  callee: string;
  /** Files that use this one: a check there may cover the call. */
  callers?: readonly SourceFile[];
  /** Files that this one uses: they may hold what is not seen here. */
  uses?: readonly SourceFile[];
}

/** Longest statement and largest function read; others are "unknown". */
const MAX_TEXT = 20_000;
const MAX_STATEMENTS = 1_000;

interface File {
  code: Code;
  /** Where each line starts. */
  lines: number[];
}
const files = new WeakMap<SourceFile, { file: File | null }>();
/** A file is read once, however many calls it holds. */
function open(source: SourceFile): File | null {
  let known = files.get(source);
  if (!known) {
    const lexed = source.lexed ?? lex(source);
    const code = codeOf({ ...source, lexed });
    known = { file: code && indexed(code) };
    files.set(source, known);
  }
  return known.file;
}
function indexed(code: Code): File {
  const lines = [0];
  for (const m of code.lexed.code.matchAll(/\n/g)) lines.push(m.index + 1);
  return { code, lines };
}
/** The innermost function around a statement. */
function functionAt({ statements, heads }: Code, i: number): Fn | undefined {
  let p = i;
  while (p >= 0 && !heads.has(p)) p = statements[p].parent;
  return heads.get(p);
}

/** The last statement of a function, or of the file. */
const endOf = ({ statements }: Code, fn: Fn | undefined) =>
  fn ? statements[fn.index].last : statements.length - 1;

/* ---------- where the call is ---------- */

const SENDS =
  /(?:^|[._>:])(?:post\w*!?|Post\w*|Do|send\w*|Send\w*|request!?|execute|curl_exec|data|upload|file_get_contents|exchange|urlopen)$/;
const MAKES_BODY = /^JSONSerialization\b/;
const lastName = (callee: string) =>
  callee.replace(/\(\)/g, '').split(/[.:>]/).at(-1) ?? '';

/** The statement and the bracket of a call, from its line and its name. */
function findCall({ code, lines }: File, line: number, callee: string) {
  const { lexed, text, statements } = code;
  const start = lines[line - 1] ?? text.length;
  const stop = (lines[line] ?? text.length + 1) - 1;
  let at = start + Math.max(0, lexed.code.slice(start, stop).search(/\S/));
  let bracket = -1;
  const from = Math.max(0, start - 300);
  const form = new RegExp(
    `(?<!\\w)${lastName(callee)}\\w*\\s*(?:<[^()]{0,200}>)?\\s*\\(`,
    'g'
  );
  for (const m of text.slice(from, stop + 1).matchAll(form)) {
    const end = from + m.index + m[0].length - 1;
    if (end < start) continue;
    at = from + m.index;
    bracket = end;
    break;
  }
  let low = 0;
  for (let high = statements.length; low < high;) {
    const middle = (low + high) >> 1;
    if (statements[middle].at > at) high = middle;
    else low = middle + 1;
  }
  return { at: low - 1, bracket };
}

/** The address of a web request may stand in a constant or a variable: on to
 * the statement that sends the request, or -1. */
function senderOf(code: Code, from: number): number {
  const { statements } = code;
  const end = endOf(code, functionAt(code, from));
  const held = new Set<string>();
  for (let n = from; n <= end; n++) {
    const { text } = statements[n];
    if (n > from && !pathsIn(text).some((x) => held.has(rootOf(x)))) continue;
    const calls = callsIn(text, code);
    if (calls.some((c) => SENDS.test(c.path) && !MAKES_BODY.test(c.path)))
      return n;
    for (const x of [
      ...(assignmentIn(text)?.names ?? []),
      ...boundIn(text, code.syntax),
      ...calls.flatMap((c) => pathsIn(c.path).slice(0, 1)),
    ])
      held.add(rootOf(x));
  }
  return -1;
}

/* ---------- the four checks ---------- */

interface Place {
  file: File;
  name: string;
  at: number;
  options: Options;
  uses: readonly SourceFile[];
}
const lineOf = ({ lexed, statements }: Code, i: number) =>
  lexed.lineAt(statements[i].at);
const here = ({ file, name }: Place, i: number) =>
  `${name}:${lineOf(file.code, i)}`;
/** The file with a function that the statement names, or the statement. */
function toOpen(p: Place, i: number): string {
  const { code } = p.file;
  const words = callsIn(code.statements[i].text, code).map((c) => c.name);
  const other = p.uses.find((u) =>
    words.some((w) => open(u)?.code.named.has(w))
  );
  return other?.file ?? here(p, i);
}
const found = (p: Place, i: number): FlowAnswer => ({
  state: 'present',
  evidence: here(p, i),
});
const none = (p: Place, i: number): FlowAnswer => ({
  state: 'absent',
  evidence: here(p, i),
});
const unsure = (evidence: string): FlowAnswer => ({
  state: 'unknown',
  evidence,
});

function toolsOf(p: Place): FlowAnswer {
  const { options, at } = p;
  const shape = shapeOf(options);
  if (asksForTools(options) && shape !== 'none')
    return options.isMixed || shape === 'unseen'
      ? unsure(here(p, at))
      : none(p, at);
  return options.isOpen ? unsure(toOpen(p, at)) : found(p, at);
}

/** The checks around one call. A language with other rules, such as Scala,
 * gets no answer at all. */
export function flowOf(q: FlowQuery): Flow {
  const { source, line, callee, uses = [] } = q;
  const file = open(source);
  if (!file) return {};
  const { code } = file;
  const { statements, text: all } = code;
  const place = findCall(file, line, callee);
  if (place.at < 0) return {};
  const isWeb = callee === 'endpoint';
  const sender = isWeb ? senderOf(code, place.at) : place.at;
  const at = sender < 0 ? place.at : sender;
  const fn = functionAt(code, at);
  const own = statements.slice(fn?.index ?? 0, endOf(code, fn) + 1);
  if (
    sender < 0 ||
    own.some((s) => /^#(?:if|\[cfg)\b/.test(s.text)) ||
    own.length > MAX_STATEMENTS ||
    own.some((s) => s.text.length > MAX_TEXT)
  ) {
    const open = unsure(`${source.file}:${lineOf(code, at)}`);
    return {
      'LR7-schema-tools': open,
    };
  }
  const { text, at: start, end } = statements[at];
  let { bracket } = place;
  if (isWeb) {
    const sent = callsIn(text, code).filter((c) => SENDS.test(c.path));
    const name = new RegExp(`(?<!\\w)${sent.at(-1)!.name}\\s*\\(`);
    bracket = all.indexOf('(', start + all.slice(start, end).search(name));
  }
  const from = bracket < 0 ? start : bracket + 1;
  const to = bracket < 0 ? end : closing(all, bracket);
  const options = optionsOf({ code, fn, at, from, to });
  // A chat session has options and earlier questions of its own.
  const isSession = /send/i.test(callee);
  options.isOpen ||=
    isSession || (callee === 'chat' && /^(?:java|kotlin)$/.test(code.syntax));
  const name = source.file;
  const p = {
    ...{ file, name, at, options, uses },
  };
  return {
    'LR7-schema-tools': toolsOf(p),
  };
}
