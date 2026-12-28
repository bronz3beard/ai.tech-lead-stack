/**
 * Whether a wrong answer is asked for again, in the languages that are not
 * parsed. Three listed forms: a counted loop, a retry library, a second call
 * after the error of the check. Each has to hold the call and the check of its
 * answer, and to send the same again. Pure.
 */
import {
  bodyOf,
  handsOn,
  isCounted,
  isKept,
  LEAVES,
  LIBRARY,
  NEXT,
  roundOf,
  runsInPlace,
  type Show,
} from './language-answer';
import {
  ARM,
  armsOf,
  around,
  assignmentIn,
  boundIn,
  callsIn,
  childrenOf,
  conditionOf,
  isSure,
  pathsIn,
  PLAIN,
  rootOf,
  topOf,
  withNumbers,
  wordsIn,
} from './language-expressions';
import { isWrap } from './language-options';
import { closing, type Code, type Fn } from './language-statements';

/** One place that asks: the model call, or a call of the function around it. */
export interface Asked {
  code: Code;
  fn: Fn | undefined;
  /** The statement, the name of the call in it, and what the call is given. */
  at: number;
  name: string;
  args: string;
  shows: readonly Show[];
  /** It calls a function that holds the model call and its check. */
  isWhole: boolean;
}

/** They catch every error, the second one also those that no name is seen of. */
const ALL = /^(?:Exception|BaseException)$/;
const ANY = /^(?:Exception|BaseException|StandardError|Throwable)$/;
const OF_NETWORK =
  /^(?:(?:API|OpenAI|Anthropic|Http|HTTP|Socket|URL|Faraday|Request|Client)\w*|\w*(?:Rate_?Limit|Time_?[oO]ut|Connect)\w*)$/;
/** The names of errors; `Faraday::Error` is a `FaradayError`. */
const errorsIn = (text: string): string[] =>
  [...text.matchAll(/(?:(\w+)::)*([A-Z]\w*[a-z]\w*)/g)].map(
    ([, of = '', name]) => (name === 'Error' ? of + name : name)
  );

/** The errors that an arm names, or null when it asks for more. */
function typesOf(code: Code, arm: number): string[] | null {
  const { statements } = code;
  const { text } = statements[arm];
  // Elixir: `rescue` with `ShapeError -> …` below it.
  const below = /^rescue$/.test(text)
    ? childrenOf(statements, arm).map((n) => statements[n].text.split('->')[0])
    : [];
  if (/\bwhen\b(?!.*(?:attempt|tries))/i.test(text)) return null;
  return errorsIn([text, ...below].join());
}
/** The arm catches what the check raises. */
function hears(code: Code, arm: number, error: string): boolean {
  const types = typesOf(code, arm);
  const raised = errorsIn(error);
  if (!types || types.length === 0) return !!types;
  const covers = raised.length > 0 ? ALL : ANY;
  return types.some((t) => covers.test(t) || raised.includes(t));
}
const isNetwork = (types: readonly string[] | null) =>
  !!types?.length && types.every((t) => OF_NETWORK.test(t));

/** No test stands between the head of the loop and statement `n`. */
const isStraight = ({ statements }: Code, scope: number, n: number) =>
  around(statements, n).every((p) => {
    const { text } = statements[p];
    return p <= scope || PLAIN.test(text);
  });
/** What is sent is the same in every round of `scope`, or the same with more
 * behind it. */
function isSame({ code, at, args }: Asked, scope: number): boolean {
  const { statements, syntax } = code;
  const isPlainText = (text: string) =>
    callsIn(text).every((c) => isWrap(c, code, text));
  if (!isPlainText(args)) return false;
  const names = new Set(pathsIn(args).map(rootOf));
  const isSent = (x: string) => names.has(rootOf(x));
  for (let size = -1; size !== names.size;) {
    size = names.size;
    for (let n = scope + 1; n <= statements[scope].last; n++) {
      const { text } = statements[n];
      // `except ValueError as e:`, and the next round gets the error too.
      if (!ARM.test(text) && boundIn(text, syntax).some(isSent)) return false;
      const set = assignmentIn(text);
      // `messages.append(…)`; what a round adds behind the call is more of it.
      const right = set
        ? set.names.some(isSent) && set.right
        : n < at &&
          callsIn(text).find((c) => pathsIn(c.path).some(isSent))?.args;
      if (!right) continue;
      const isOther =
        !!set &&
        (n > at || !isStraight(code, scope, n) || !isSure(code, n)) &&
        !pathsIn(right).some(isSent);
      if (!isPlainText(right) || isOther) return false;
      for (const x of pathsIn(right)) names.add(rootOf(x));
    }
  }
  const { text } = statements[scope];
  const byLoop = assignmentIn(text)?.names ?? [];
  // Kotlin: `repeat(3) { ask(texts[it]) }`
  return ![...byLoop, 'it', ...boundIn(text, syntax)].some(isSent);
}

/** `if (fast) break`, `else throw …`, `fast and return`. */
const MAY_LEAVE =
  /(?:^|[:;)]\s*|\b(?:else|and|or)\s+|[-=]>\s*|(?:&&|\|\||\?\?|\?:)\s*)(?:return|break|raise|throw|rethrow)\b/;
/** The way on from statement `n` may leave the loop, and not because it was the
 * last round. */
function mayLeave(code: Code, scope: number, n: number): boolean {
  const { statements, syntax } = code;
  const { last: from, parent } = statements[n];
  const end = statements[scope].last;
  const isAfterArm = ARM.test(statements[n].text);
  const words = new Set(wordsIn(statements[scope].text));
  /** `if attempt == 2` */
  const isLastRound = (p: number) => {
    const test = withNumbers(conditionOf(code, p)?.test ?? '', code);
    const counter = /(\w+)\s*(?:==|>=?)\s*[1-9]/.exec(test)?.[1];
    if (!counter) return false;
    const grows = new RegExp(
      `(?<!\\w)${counter}\\s*\\+[+=]|\\+\\+\\$?${counter}\\b`
    );
    return (
      words.has(counter) ||
      statements.slice(scope, end + 1).some((s) => grows.test(s.text))
    );
  };
  for (let m = from + 1; m <= end; m++) {
    const s = statements[m];
    // For other errors, and for a try without one.
    const isOther =
      ARM.test(s.text) ||
      (isAfterArm && s.parent === parent && /^(?:else|finally)\b/.test(s.text));
    if (isOther || code.heads.has(m)) {
      m = s.last;
      continue;
    }
    const found = MAY_LEAVE.exec(s.text)?.[0];
    if (!found) continue;
    const inside = around(statements, m).filter((p) => p > from);
    // It leaves a loop or a `switch` in this one.
    const isInner =
      found.endsWith('break') &&
      // `break 2`, `break outer`
      !/\bbreak\s+\w/.test(s.text) &&
      inside.some((p) =>
        (syntax === 'python' ? /^(?:for|while)\b/ : INNER).test(
          statements[p].text
        )
      );
    if (!isInner && ![m, ...inside].some(isLastRound)) return true;
  }
  return false;
}
const INNER = /^(?:for|foreach|while|loop|do|case|default)\b/;

/** Whether a wrong answer that shows at `show` gets a new round of `scope`. */
function goesRound(code: Code, scope: number, show: Show): boolean {
  const { statements } = code;
  const { i, does, error, branch } = show;

  if (does === 'bad')
    return branch.some((s) => NEXT.test(s)) && roundOf(code, i) === scope;
  if (does === 'good')
    return (
      // `if (a.status) return a else throw …`
      branch.some((s) => /^(?:return|break)\b(?![\s\S]*\selse\s)/.test(s)) &&
      !mayLeave(code, scope, i)
    );
  const arm = armsOf(code, i, scope).find((a) => hears(code, a, error));
  if (arm === undefined) return false;
  // `catch (JsonException e) { throw new ShapeError(e); }`
  const next = childrenOf(statements, arm).find((n) =>
    /^(?:raise|throw)\b/.test(statements[n].text)
  );
  if (next !== undefined) {
    const { text } = statements[next];
    return goesRound(code, scope, { ...show, i: next, error: text });
  }
  // `if attempt == 0: raise`: the first error leaves.
  const isAtOnce = childrenOf(statements, arm).some((n) => {
    const c = conditionOf(code, n);
    return c && !/(?:==|>=?)\s*[1-9]/.test(withNumbers(c.test, code));
  });
  if (isAtOnce) return false;
  const again = bodyOf(code, arm);
  if (again.some((s) => NEXT.test(s))) return roundOf(code, arm) === scope;
  return !again.some((s) => LEAVES.test(s)) && !mayLeave(code, scope, arm);
}
/** A right answer leaves the loop. */
function getsOut({ statements }: Code, scope: number, { i, does }: Show) {
  return (
    does === 'good' ||
    statements
      .slice(i, statements[scope].last + 1)
      .some(({ text }) => /^(?:return|break)\b/.test(text))
  );
}

/** A bare `retry` may be anybody's. The head of the file says whose. */
const MAX_HEAD = 5_000;
const IMPORTS =
  /^(?:from|import|use) (?:\w+, ){0,9}(?:tenacity|backoff|com\.github\.michaelbull|Illuminate|OpenAI\\Laravel)\b|package:retry\/|\/retry-go\b/m;
/** Options that ask for more than the type of the error, or turn it around. */
const PICKS =
  /!|exclude|ignore|abort|no_?retry|predicate|condition|give_?up|_?if(?!_exception_type|: \(e\) => e is \w+$)|\bretry\s*=(?!\s*retry_if)/i;
/** An option with the errors to ask again for. */
const NAMES_ERRORS = /\bon\w*\s*[:=]|retry_?(?:on|if)/i;
/** `stop_after_attempt(1)`, `retry(0)`, `tries: limit`: once, or nobody knows
 * how often. */
const ONCE =
  /(?:attempt|tries|times)\w*(?:<\w+>)?\s*[=:(](?![\s=:(]*[2-9])|retry\(\s*(?:[01]\b|[$a-z_][\w .]*[,)])/i;
/** Which errors a retry library in statement `i` asks again for. */
function library(code: Code, i: number, shows: readonly Show[]) {
  const { text } = code.statements[i];
  const m = LIBRARY.exec(text);
  if (!m) return null;
  const isKnown =
    /Retr/.test(m[0]) ||
    IMPORTS.test(code.lexed.uncommented.slice(0, MAX_HEAD));
  if (!isKnown || code.named.has('retry')) return 'maybe';
  const rest = text.slice(m.index + m[0].length).trimStart();
  const args = rest.slice(0, closing(rest, 0));
  const types = errorsIn(args).filter(
    (t) =>
      /Err|Exc/.test(t) ||
      /on_exception/.test(m[0]) ||
      new RegExp(`\\b${t}(?:\\.|::)class`).test(args)
  );
  const raised = shows.flatMap((s) => errorsIn(s.error));
  const isRaised = types.some((t) => ALL.test(t) || raised.includes(t));
  if (isNetwork(types) && !isRaised) return 'network';
  const isAll = isRaised || (types.length === 0 && !NAMES_ERRORS.test(args));
  const isMore =
    !PICKS.test(args) && !ONCE.test(withNumbers(m[0] + rest, code));
  return isAll && isMore ? 'all' : 'maybe';
}

/** Ruby: `retry if attempts < 3`, and not `> 3` or `strict && attempts < 3`. */
const TELLS_RETRY =
  /^retry\s+if\s(?:[^<>&|]*<=?\s*[2-9]|[\s(]*[2-9]\s*>=?[^<>&|]*)[\s)]*$/;
const flat = (text: string) => text.replace(/\s+/g, '');

/** The statement that asks again for a wrong answer, or null without proof. */
export function askedAgain(q: Asked): number | null {
  const { code, fn, at, name, args, shows } = q;
  const { statements } = code;
  const start = fn?.index ?? -1;
  const outer = around(statements, at);
  const loop = outer.find((o) => isCounted(code, o));
  if (
    loop !== undefined &&
    isSame(q, loop) &&
    shows.some((s) => goesRound(code, loop, s) && getsOut(code, loop, s))
  )
    return loop;
  const raising = shows.filter((s) => s.does === 'raises');
  const asksSame = (text: string) =>
    q.isWhole &&
    callsIn(text).some((c) => {
      const [was, is] = [flat(args), flat(c.args)];
      return (
        c.name === name &&
        (is === was || is.startsWith(`${was}+`)) &&
        !isKept(text.slice(0, c.from))
      );
    });
  for (const { i, error } of raising)
    for (const arm of armsOf(code, i, start)) {
      if (!hears(code, arm, error)) continue;
      const again = bodyOf(code, arm);
      const isTold = again.some((b) => TELLS_RETRY.test(withNumbers(b, code)));
      if (isTold && isSame(q, statements[arm].parent)) return arm;
      if (again.some(asksSame)) return arm;
    }
  // Go: `a, err := once(q)`, then `if err != nil { a, err = once(q) }`
  const next = statements[at].last + 1;
  const c = statements[next] && conditionOf(code, next);
  const is = /^(?:err\s*!=\s*nil|errors\.Is\(\s*err\s*,\s*(\w+)\s*\))$/.exec(
    c?.test ?? ''
  );
  const isOfCall = assignmentIn(statements[at].text)?.names.at(-1) === 'err';
  const isRaised =
    is && isOfCall && raising.some((s) => !is[1] || s.error.includes(is[1]));
  if (isRaised && c!.branch.some(asksSame)) return next;
  const isFree =
    raising.length > 0 &&
    raising.every((s) => armsOf(code, s.i, start).length === 0);
  // The marks above the function: `@retry`.
  const top = topOf(statements, start);
  const marks = Array.from({ length: start - top }, (_, n) => top + n);
  const by = [...outer, ...marks].find(
    (h) => library(code, h, raising) === 'all'
  );
  return isFree && by !== undefined ? by : null;
}

const WORDS =
  /retr(?:y|ies)|attempt|back_?off|\bagain\b|resilien|polly|failsafe|polic(?:y|ies)|pipeline|\btries\b|\bredo\b/i;
/** An option of the client, which asks again for errors of the network. */
const OF_CLIENT = /(?:max|with|num)_?retries\w*/gi;
/** A statement speaks of a second try. */
export const namesRetry = (text: string) =>
  WORDS.test(text.replace(OF_CLIENT, ''));
const ROUND = /^while\b|^for\b[^:]*;|\.times\b/;

/** Something around the call looks as if it asks again. */
export function looksRetried(q: Asked): boolean {
  const { code, fn, at, name, args, shows } = q;
  const { statements } = code;
  const start = fn?.index ?? -1;
  const end = fn ? statements[start].last : statements.length - 1;
  const arms = armsOf(code, at, start);
  // A pasted loop before the call that nobody has moved the call into.
  const isUnwritten = /\bnot written yet\b/i.test(
    code.lexed.uncommented.slice(statements[start]?.at ?? 0, statements[at].at)
  );
  // Only a lost connection is tried again.
  const isOfNetwork =
    arms.length > 0 && arms.every((a) => isNetwork(typesOf(code, a)));
  for (let n = topOf(statements, Math.max(0, start)); n <= end; n++) {
    const { text, parent, last } = statements[n];
    if (isUnwritten && last < at) continue;
    const by = library(code, n, shows);
    if (by ? by !== 'network' : !isOfNetwork && namesRetry(text)) return true;
    if (n === at || n === start || isOfNetwork) continue;
    const isSecond = callsIn(text).some((c) => {
      const isMore = flat(c.args).startsWith(flat(args));
      if (c.name === fn?.name) return true;
      return c.name === name
        ? isMore || parent !== statements[at].parent
        : isMore && arms.includes(parent);
    });
    if (isSecond) return true;
  }
  return [at, ...around(statements, at)].some((p) => {
    const { text } = statements[p];
    if (p < start) return false;
    if (p === at) return handsOn(code, p);
    const isRound = isCounted(code, p) || ROUND.test(text);
    return isRound || /^for/.test(text)
      ? (isRound && !isOfNetwork) || shows.some((s) => goesRound(code, p, s))
      : !runsInPlace(code, p);
  });
}
