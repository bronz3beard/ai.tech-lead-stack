/**
 * What happens around one model call in a language that is not parsed: is the
 * input limited, is the answer checked, is a bad answer asked for again, are
 * tools and a fixed shape asked for at once? `present` needs a listed proof,
 * `absent` needs that nothing in reach looks like the check, everything else is
 * `unknown`, with the place to open. Pure.
 */
import { ANSWER, follow, type Followed } from './language-answer';
import {
  around,
  assignmentIn,
  type Call,
  callsIn,
  holds,
  pathsIn,
  rootOf,
  topOf,
  wordsIn,
} from './language-expressions';
import { limitOf, looksLimited } from './language-limit';
import { type IsKnown, wrapperOf } from './language-marks';
import {
  asksForTools,
  type Options,
  optionsOf,
  shapeOf,
} from './language-options';
import { askedAgain, looksRetried, namesRetry } from './language-retry';
import {
  addTo,
  closing,
  type Code,
  codeOf,
  type Fn,
} from './language-statements';
import { lex, type Lexed } from './lex';

export type FlowCheck =
  'CL-TYPE' | 'LR7-context-budget' | 'LR7-retry' | 'LR7-schema-tools';
export interface FlowAnswer {
  state: 'present' | 'absent' | 'unknown';
  /** `file:line` of what shows it, or what to open: a place or a file. Behind
   * a comma it may say why. */
  evidence: string;
}
/** `LR7-retry` is left out when the answer is not read as data. */
export type Flow = Partial<Record<FlowCheck, FlowAnswer>>;
export interface SourceFile {
  file: string;
  text: string;
  lexed?: Lexed;
}
export interface Callers {
  files: readonly SourceFile[];
  /** A file that may call it too, where nobody can tell. */
  unclear?: string;
}
export interface FlowQuery {
  source: SourceFile;
  /** Line and name of the call, as its touchpoint gives them. */
  line: number;
  callee: string;
  /** The other files that call a function of this name: a check there may
   * cover the call. */
  callersOf?: (name: string) => Callers;
  /** Files that this one uses: they may hold what is not seen here. */
  uses?: readonly SourceFile[];
}

/** Longest statement and largest function read; others are "unknown". */
const MAX_TEXT = 20_000;
const MAX_STATEMENTS = 1_000;
/** How many places in a file that name a function are looked at, and how many
 * functions above the call. */
const MAX_SITES = 40;
const MAX_ABOVE = 40;

interface File {
  code: Code;
  /** Where each line starts. */
  lines: number[];
  /** The statements that hold each word. */
  named: Map<string, number[]>;
  /** The functions and types of each name. */
  declared: Map<string, number[]>;
  /** A type or a framework in it limits a text. */
  declaresLimit: boolean;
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
  const named = new Map<string, number[]>();
  const declared = new Map<string, number[]>();

  for (const [i, s] of code.statements.entries()) {
    for (const word of wordsIn(s.text)) addTo(named, word, i);
    if (nameOf(code, i)) addTo(declared, nameOf(code, i), i);
  }
  const declaresLimit = DECLARES_LIMIT.test(code.lexed.uncommented);
  return { code, lines, named, declared, declaresLimit };
}
const TYPE = /(?:^|\s)(?:class|struct|record|impl)\s+(\w+)/;
/** The name of the function or the type that a statement starts, or ''. */
const nameOf = ({ heads, statements }: Code, i: number) =>
  heads.get(i)?.name ?? TYPE.exec(statements[i].text)?.[1] ?? '';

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
    `${lastName(callee)}\\w*\\s*(?:<[^()]{0,200}>)?\\s*\\(`,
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
    const calls = callsIn(text);
    if (calls.some((c) => SENDS.test(c.path))) return n;
    for (const x of assignmentIn(text)?.names ?? []) held.add(rootOf(x));
  }
  return -1;
}

/* ---------- the four checks ---------- */

interface Place {
  file: File;
  name: string;
  at: number;
  fn: Fn | undefined;
  /** What is given to the call, and where it stands. */
  args: string;
  from: number;
  to: number;
  call: Call | undefined;
  options: Options;
  isSession: boolean;
  /** Who calls a function, and whether the one around the call may be called in
   * another way. */
  usesOf: (name: string) => Uses;
  isHidden: boolean;
  uses: readonly SourceFile[];
}
/** A place that calls a function. */
interface Site {
  code: Code;
  where: string;
  isOwn: boolean;
  fn: Fn | undefined;
  at: number;
  call: Call;
}
interface Uses {
  sites: Site[];
  /** A place or a file that may use it in a way that is not followed. */
  lost?: string;
}
const LAMBDA =
  /\b(?:lambda|proc|func|fn|function)\b|->|=>|^\s*(?:\([^()]*\)\s*(?:async\W*)?)?\{\}|^\s*(?:move\s*)?\|/;
/** The function in a statement has no name of its own, only that of a variable
 * or none: `ask = lambda q: …`, `return func(q string) …`. */
function isBound(text: string): boolean {
  const right =
    assignmentIn(text)?.right ?? /^return\b([\s\S]*)/.exec(text)?.[1] ?? '';
  const at = right.search(LAMBDA);
  return at >= 0 && !/\w\s*\(/.test(right.slice(0, at));
}
const bare = (name: string) => name.replace(/[?!]$/, '');
/** Python's `import app.ask as asker` gives a file another name. */
const LOADS =
  /^(?:from|import|(?:pub\s+)?use|using|alias|require\w*|package|export|part)\b/;
/** A statement that names a function and does not call it: the function may go
 * on under another name, or to something that calls it. A label and a variable
 * of the same name are something else. */
function givesAway(code: Code, i: number, name: string): boolean {
  const { statements } = code;
  const { text } = statements[i];
  if (LOADS.test(text))
    return new RegExp(`(?<!^import\\s[\\w.]*)\\b${name}\\s+as\\b`).test(text);
  const isIn = (part: string) =>
    new RegExp(`(?<!\\w)${name}(?!\\w)(?!\\s*(?:=(?![=>~])|:(?!:)))`).test(
      part
    );
  // `class Asker`, and the field `String answer;` of one.
  const isField =
    /^[\w<>[\]?.,*`\s]+$/.test(text) &&
    /\b(?:struct|record|class)\b/.test(statements[statements[i].parent]?.text);
  if (!isIn(text) || nameOf(code, i) === name || isField) return false;
  const fn = functionAt(code, i);
  if (fn?.params.some((p) => p.name === name)) return false;
  const set = statements
    .slice(fn?.index ?? 0, endOf(code, fn) + 1)
    .map((s) => assignmentIn(s.text))
    .filter((x) => x?.names.includes(name));
  return set.length === 0 || set.some((x) => isIn(x!.right));
}
/** The places in the file of the call and in those of its callers that call a
 * function of this name. */
function usesIn(file: File, name: string, q: FlowQuery): Uses {
  const { files: others = [], unclear } = q.callersOf?.(name) ?? {};
  let lost = unclear;
  const sites = [q.source, ...others].flatMap((source) => {
    const its = open(source);
    // A language with other rules, such as Scala.
    if (!its) lost ??= source.file;
    if (!its) return [];
    const { code } = its;
    const named = its.named.get(name) ?? [];
    if (named.length > MAX_SITES) lost ??= source.file;
    return named.slice(0, MAX_SITES).flatMap((at): Site[] => {
      const ofType = [at, ...around(code.statements, at)].some(
        (i) => TYPE.exec(code.statements[i].text)?.[1] === name
      );
      // What a type says of itself, such as `getLogger(Tagger.class)`, is no
      // use of it.
      if (ofType || bare(code.heads.get(at)?.name ?? '') === name) return [];
      const where = `${source.file}:${lineOf(code, at)}`;
      const call = callsIn(code.statements[at].text).find(
        (c) => bare(c.name) === name
      );
      if (!call && givesAway(code, at, name)) lost ??= where;
      const isOwn = its === file;
      return call
        ? [{ code, where, isOwn, fn: functionAt(code, at), at, call }]
        : [];
    });
  });
  return { sites, lost };
}
/** Functions that are called without their name: `asker(q)`,
 * `AskJob.perform_later(q)`. */
const BY_TYPE =
  /^(?:__\w+|init(?:ialize)?|call(?:AsFunction)?|invoke|perform)$/;
/** The type that a function belongs to, or ''. */
const typeAround = (code: Code, { index }: Fn) =>
  around(code.statements, index)
    .map((o) => TYPE.exec(code.statements[o].text)?.[1])
    .find(Boolean) ?? '';
/** Goes from the function around the call to those that call it, and on to
 * those that call them: to the first place that may be the check, or where
 * nobody can tell what else runs before or after one of them. */
function above(
  p: Place,
  look: (s: Site) => 'check' | 'on' | 'end',
  isKnown: IsKnown
): string | undefined {
  if (p.isHidden) return here(p, p.at);
  const seen = new Set<string>();
  const todo: (Pick<Site, 'code'> & { fn: Fn; where?: string })[] = p.fn
    ? [{ code: p.file.code, fn: p.fn }]
    : [];
  // The list grows while it is read.
  for (const { code, fn, where } of todo) {
    const wrapper = wrapperOf({ code, fn, isKnown });
    if (wrapper !== undefined) return where ?? here(p, wrapper);
    // Its name was not read whole, so its callers were not found.
    if (/[^\0-\x7f]/.test(code.statements[fn.index].text.split('(')[0]))
      return where ?? here(p, fn.index);
    const name = bare(fn.name);
    if (seen.has(name)) continue;
    seen.add(name);
    const { sites, lost } = p.usesOf(name);
    for (const s of sites) {
      const found = look(s);
      if (found === 'check' || seen.size > MAX_ABOVE) return s.where;
      if (found === 'on' && s.fn) todo.push({ ...s, fn: s.fn });
    }
    // Who makes one of that type may call it, as `A(q)` calls `forward`.
    const isNamed = sites.length > 0 && !BY_TYPE.test(name);
    const type = !isNamed && typeAround(code, fn);
    const other = type && p.usesOf(type);
    const isOther = (s: Site) => !sites.some((x) => x.code === s.code);
    const made = other ? (other.lost ?? other.sites.find(isOther)?.where) : '';
    if (lost ?? made) return lost ?? made;
  }
  return undefined;
}

const lineOf = ({ lexed, statements }: Code, i: number) =>
  lexed.lineAt(statements[i].at);
const here = ({ file, name }: Place, i: number) =>
  `${name}:${lineOf(file.code, i)}`;
/** The file with a function that the statement names, or the statement. */
function toOpen(p: Place, i: number): string {
  const { code } = p.file;
  const words = callsIn(code.statements[i].text).map((c) => c.name);
  const other = p.uses.find((u) =>
    words.some((w) => open(u)?.code.named.has(w))
  );
  return other?.file ?? here(p, i);
}
const asOwn = (text: string, call: Call | undefined) =>
  call ? text.slice(0, call.from) + ANSWER + text.slice(call.close + 1) : text;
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

function answerOf(p: Place, f: Followed): FlowAnswer {
  const { at, options } = p;
  const shape = shapeOf(options);
  if (f.proof !== undefined) return found(p, f.proof);
  if (shape === 'fixed')
    return options.isMixed ? unsure(here(p, at)) : found(p, at);
  if (f.maybe !== undefined || f.read === undefined)
    return unsure(toOpen(p, f.maybe ?? f.passed ?? at));
  if (/unseen|loose/.test(shape) || options.isGiven)
    return unsure(toOpen(p, at));
  if (f.leaves) {
    if (
      f.kind === 'free' &&
      (!p.fn || p.usesOf(bare(p.fn.name)).sites.length === 0)
    )
      return unsure(here(p, f.read));
    const look = (s: Site) => {
      const own = asOwn(s.code.statements[s.at].text, s.call);
      const { maybe, leaves } = follow({ ...s, own, gives: 'data' });
      if (maybe !== undefined) return 'check';
      return leaves ? 'on' : 'end';
    };
    const other = above(p, look, ({ text }) => namesRetry(text));
    if (other) return unsure(other);
  }
  const gap = none(p, f.read);
  // Something reads it into a type, and that proves nothing.
  if (f.kind === 'lax')
    gap.evidence += `, ${f.type} accepts an answer without its fields`;
  return gap;
}

/** Limits in a declaration that a framework holds the input to, a format that
 * cuts (`{text:.8000}`, `%.*s`), and options that make the service or the
 * library cut the input. */
const DECLARES_LIMIT =
  /StringLength|\blength:\s*\{|\bmax\s*[:=]\s*\d{3}|[:%]\.(?:\d{3}|[*{])/;
const CUTS_ELSEWHERE = /num_?ctx/i;

const MAKES = ['__init__', 'initialize', '__construct'];

function budgetOf(p: Place): FlowAnswer {
  const { file, fn, at, options } = p;
  const { code } = file;
  const proof = p.isSession ? 'unseen' : limitOf({ ...p, code });
  if (typeof proof === 'number') return found(p, proof);
  const looks = (its: Code, from: number, end: number) => {
    for (let i = topOf(its.statements, from); i <= end; i++)
      if (looksLimited(its, i)) return i;
    return -1;
  };
  // The next round of a loop sends what the last one left.
  const outer = around(code.statements, at).filter(
    (o) => o > (fn?.index ?? -1)
  );
  const own = looks(
    code,
    fn?.index ?? 0,
    code.statements[outer.at(-1) ?? at].last
  );
  if (own >= 0) return unsure(toOpen(p, own));
  // A helper, a type that checks itself, the constructor of the own class.
  const used = new Set(
    code.statements
      .slice(fn?.index ?? 0, at + 1)
      .flatMap((s) => wordsIn(s.text))
  );
  for (const o of around(code.statements, at)) used.add(nameOf(code, o));
  const helper = [...used, ...MAKES]
    .flatMap((name) => file.declared.get(name)?.slice(0, MAX_SITES) ?? [])
    .filter((i) => !holds(code.statements, i, at))
    .find((i) => looks(code, i, code.statements[i].last) >= 0);
  if (helper !== undefined) return unsure(here(p, helper));
  if (
    proof === 'unseen' ||
    options.isGiven ||
    CUTS_ELSEWHERE.test(options.text) ||
    file.declaresLimit
  )
    return unsure(toOpen(p, at));
  const look = (s: Site) =>
    looks(s.code, s.fn?.index ?? 0, s.at) >= 0 || givesShort(s)
      ? 'check'
      : 'on';
  const other = above(p, look, ({ text }) => namesRetry(text));
  return other ? unsure(other) : none(p, at);
}
/** What a place gives to the function may be limited, or is written out. */
function givesShort({ code, fn, at, call }: Site): boolean {
  const { text, statements } = code;
  if (call.args.trim() === '') return false;
  if (pathsIn(call.args).length === 0) return true;
  const { at: start, end } = statements[at];
  const name = new RegExp(`${call.name}\\s*(?:<[^()]*>)?\\s*\\(`);
  const from = text.indexOf('(', start + text.slice(start, end).search(name));
  const to = closing(text, from);
  return limitOf({ code, fn, at, from: from + 1, to }) !== null;
}

/** `instructor` asks again when the answer does not fit its model. */
const FOR_MODEL = /\bresponse_?model\b/i;
const RETRIES = /\bmax_?retries\b(?:\s*[:=]\s*(\d+))?/i;

function retryOf(p: Place, { shows }: Followed): FlowAnswer {
  const { fn, at, args, call } = p;
  const { text } = p.options;
  const tries = RETRIES.exec(args);
  if (FOR_MODEL.test(text) && tries?.[1] !== '0')
    return tries?.[1] ? found(p, at) : unsure(here(p, at));
  const own = {
    code: p.file.code,
    fn,
    at,
    name: call?.name ?? '',
    args,
    shows,
    isWhole: false,
  };
  const raising = shows.filter((s) => s.does === 'raises');
  const asked = (s: Site) => ({
    ...s,
    name: s.call.name,
    args: s.call.args,
    shows: raising.map((r) => ({ ...r, i: s.at })),
    isWhole: true,
  });
  const sites = fn ? p.usesOf(bare(fn.name)).sites : [];
  for (const s of [own, ...sites.filter((s) => s.isOwn).map(asked)]) {
    const proof = askedAgain(s);
    if (proof !== null) return found(p, proof);
  }
  if (looksRetried(own)) return unsure(toOpen(p, at));
  const other = above(
    p,
    (s) => (looksRetried(asked(s)) ? 'check' : 'on'),
    // What is left of the marks that name a second try is for the network.
    ({ code, i, text, isOfType }) =>
      namesRetry(text) ? !isOfType : looksLimited(code, i)
  );
  return other ? unsure(other) : none(p, at);
}

function toolsOf(p: Place): FlowAnswer {
  const { options, at, call } = p;
  const shape = shapeOf(options);
  // `chat.with_tool(…).with_schema(…).ask(q)`, `ask<Answer>(q, options)`
  const text = p.file.code.statements[at].text;
  const chain = call ? call.path + text.slice(call.close) : '';
  const isElsewhere =
    /tool|function|schema|structured|entity|format/i.test(chain) ||
    (!!call?.type && asksForTools(options));
  if (isElsewhere) return unsure(here(p, at));
  if (asksForTools(options) && shape !== 'none')
    return options.isMixed || shape === 'unseen'
      ? unsure(here(p, at))
      : none(p, at);
  return options.isOpen ? unsure(toOpen(p, at)) : found(p, at);
}

const READS_JSON = /json|decode|mapper\.read/i;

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
    (!isWeb && place.bracket < 0) ||
    own.some((s) => /^#\[cfg\b/.test(s.text)) ||
    own.length > MAX_STATEMENTS ||
    own.some((s) => s.end - s.at > MAX_TEXT)
  ) {
    const open = unsure(`${source.file}:${lineOf(code, at)}`);
    return {
      'CL-TYPE': open,
      'LR7-context-budget': open,
      'LR7-retry': open,
      'LR7-schema-tools': open,
    };
  }
  const { text, at: start, end } = statements[at];
  const calls = callsIn(text);
  const call = isWeb
    ? calls.filter((c) => SENDS.test(c.path)).at(-1)
    : calls.find((c) => c.name.startsWith(lastName(callee)));
  let { bracket } = place;
  if (isWeb) {
    const name = new RegExp(`${call!.name}\\s*\\(`);
    bracket = all.indexOf('(', start + all.slice(start, end).search(name));
  }
  const from = bracket + 1;
  const to = closing(all, bracket);
  const args = all.slice(from, to);
  const options = optionsOf({ code, fn, at, from, to });
  // A chat session has options and earlier questions of its own.
  const isSession =
    /send/i.test(callee) ||
    (callee === 'chat' && /^(?:java|kotlin)$/.test(code.syntax));
  options.isOpen ||= isSession;
  const name = source.file;
  const known = new Map<string, Uses>();
  const usesOf = (of: string) => {
    const found = known.get(of) ?? usesIn(file, of, q);
    known.set(of, found);
    return found;
  };
  const isHidden = [at, ...around(statements, at)]
    .filter((o) => o > (fn?.index ?? -1))
    .some((o) => isBound(statements[o].text));
  const p = {
    ...{ file, name, at, fn, args, from, to, call, options, uses },
    ...{ isSession, usesOf, isHidden },
  };
  const f = follow({
    code,
    fn,
    at,
    own: asOwn(text, call),
    gives: isWeb ? 'reply' : 'text',
  });
  const readsJson = (its: Code, i: number, f?: Fn) =>
    its.statements
      .slice(i, endOf(its, f) + 1)
      .some((s) => READS_JSON.test(s.text));
  // `parse(ask(q))`: a function that nobody reads here gets the text.
  const isPassed = (s: Site) => {
    const own = asOwn(s.code.statements[s.at].text, s.call);
    return follow({ ...s, own, gives: 'text' }).passed !== undefined;
  };
  const mayBeData =
    f.passed !== undefined ||
    readsJson(code, at + 1, fn) ||
    (fn ? usesOf(bare(fn.name)).sites : []).some(
      (s) => readsJson(s.code, s.at, s.fn) || isPassed(s)
    );
  const out: Flow = {
    'CL-TYPE': answerOf(p, f),
    'LR7-context-budget': budgetOf(p),
  };
  if (f.read !== undefined || /fixed|loose/.test(shapeOf(options)))
    out['LR7-retry'] = retryOf(p, f);
  else if (mayBeData) out['LR7-retry'] = unsure(toOpen(p, at));
  return { ...out, 'LR7-schema-tools': toolsOf(p) };
}
